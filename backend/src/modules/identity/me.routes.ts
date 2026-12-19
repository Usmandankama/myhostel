import { Elysia, t } from "elysia";
import { UniqueConstraintError, type Transaction } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff } from "../../lib/audit";
import { badRequest } from "../../lib/errors";
import { dataOf, errorResponses } from "../../lib/http";
import { claimUpload } from "../../lib/uploads";
import { STUDENT, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Membership, StudentProfile, University } from "../../models";
import {
  EmergencyContactSchema,
  GenderSchema,
  MeMembershipSchema,
  StudentProfileSchema,
  UniversitySchema,
  UserSchema,
  toMeMembership,
  toStudentProfile,
  toUniversity,
  toUser,
} from "./schemas";

export const meRoutes = new Elysia({ tags: ["Me"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "/me",
    async ({ user }) => {
      const memberships = await Membership.findAll({
        where: { userId: user.id, status: "active" },
        include: [{ model: University, as: "university", where: { status: "active" } }],
        order: [[{ model: University, as: "university" }, "name", "ASC"]],
      });
      return { data: { user: toUser(user), memberships: memberships.map(toMeMembership) } };
    },
    {
      signedIn: true,
      response: dataOf(t.Object({ user: UserSchema, memberships: t.Array(MeMembershipSchema) })),
      detail: {
        summary: "The signed-in user and the universities they belong to",
        description: "The only /v1 route that doesn't need X-University-Id.",
      },
    },
  )

  .patch(
    "/me",
    async ({ user, body }) => {
      const changes: { name?: string; phone?: string | null } = {};
      if (body.name !== undefined) changes.name = body.name.trim();
      if (body.phone !== undefined) changes.phone = body.phone?.trim() || null;
      await user.update(changes);
      return { data: toUser(user) };
    },
    {
      signedIn: true,
      body: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 120 })),
        phone: t.Optional(t.Nullable(t.String({ maxLength: 30 }))),
      }),
      response: dataOf(UserSchema),
      detail: { summary: "Edit your name and phone" },
    },
  )

  .get("/university", ({ university }) => ({ data: toUniversity(university) }), {
    member: "any",
    response: dataOf(UniversitySchema),
    detail: { summary: "The current university's name, logo, colour, timezone and settings" },
  })

  .get(
    "/me/student-profile",
    async ({ user, university }) => {
      const profile = await StudentProfile.findOne({ where: { userId: user.id, universityId: university.id } });
      return { data: profile ? toStudentProfile(profile) : null };
    },
    {
      member: STUDENT,
      response: dataOf(t.Nullable(StudentProfileSchema)),
      detail: { summary: "Your student profile at this university, or null if not filled in yet" },
    },
  )

  .put(
    "/me/student-profile",
    async ({ user, university, meta, body }) => {
      const values = {
        matricNumber: body.matricNumber.trim().toUpperCase(),
        programme: body.programme.trim(),
        gender: body.gender,
        emergencyContactName: body.emergencyContact.name.trim(),
        emergencyContactPhone: body.emergencyContact.phone.trim(),
        emergencyContactRelationship: body.emergencyContact.relationship.trim(),
        idDocumentKey: body.idDocumentKey ?? null,
      };

      const checkIdDocument = (key: string, transaction: Transaction) =>
        claimUpload(key, { universityId: university.id, purpose: "id_document", userId: user.id, field: "idDocumentKey" }, transaction);

      try {
        const profile = await sequelize.transaction(async (transaction) => {
          const existing = await StudentProfile.findOne({
            where: { userId: user.id, universityId: university.id },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });

          if (!existing) {
            if (values.idDocumentKey) await checkIdDocument(values.idDocumentKey, transaction);
            const created = await StudentProfile.create(
              { userId: user.id, universityId: university.id, ...values },
              { transaction },
            );
            await audit(
              { user, university, meta },
              { action: "student_profile.created", entityType: "student_profile", entityId: created.id },
              transaction,
            );
            return created;
          }

          if (values.idDocumentKey && values.idDocumentKey !== existing.idDocumentKey) {
            await checkIdDocument(values.idDocumentKey, transaction);
          }
          const changes = diff(existing.get(), values, [
            "matricNumber",
            "programme",
            "gender",
            "emergencyContactName",
            "emergencyContactPhone",
            "emergencyContactRelationship",
            "idDocumentKey",
          ]);
          // Changing what the housing office checked means it has to be checked again
          const needsReverify = "matricNumber" in changes || "gender" in changes || "idDocumentKey" in changes;
          await existing.update(
            { ...values, ...(needsReverify && { verifiedAt: null, verifiedById: null }) },
            { transaction },
          );
          if (Object.keys(changes).length) {
            await audit(
              { user, university, meta },
              { action: "student_profile.updated", entityType: "student_profile", entityId: existing.id, changes },
              transaction,
            );
          }
          return existing;
        });
        return { data: toStudentProfile(profile) };
      } catch (err) {
        if (err instanceof UniqueConstraintError) {
          throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
            matricNumber: "Another student already uses this matric number.",
          });
        }
        throw err;
      }
    },
    {
      member: STUDENT,
      body: t.Object({
        matricNumber: t.String({ minLength: 3, maxLength: 30 }),
        programme: t.String({ minLength: 2, maxLength: 150 }),
        gender: GenderSchema,
        emergencyContact: EmergencyContactSchema,
        /** `key` from POST /v1/uploads with purpose `id_document`. Leaving it out or null removes the document. */
        idDocumentKey: t.Optional(t.Nullable(t.String({ maxLength: 300 }))),
      }),
      response: dataOf(StudentProfileSchema),
      detail: {
        summary: "Create or replace your student profile",
        description: "Changing matric number, gender or ID document clears the housing office's verification.",
      },
    },
  );
