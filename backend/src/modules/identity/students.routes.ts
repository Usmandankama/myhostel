import { Elysia, t } from "elysia";
import { Op, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, notify } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { IdParams, dataOf, likePattern, listQuery, pageOf, paginate, parseSort, searchQuery, errorResponses } from "../../lib/http";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Membership, StudentProfile, User } from "../../models";
import { MembershipStatusSchema, StudentListItemSchema, toStudentListItem } from "./schemas";

const studentInclude = (universityId: string) => [
  { model: User, as: "user", required: true },
  { model: StudentProfile, as: "studentProfile", required: false, where: { universityId } },
];

export const studentRoutes = new Elysia({ prefix: "/students", tags: ["Students"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const where: WhereOptions = { universityId: university.id, role: "student" };
      const and: WhereOptions[] = [];
      if (query.status) and.push({ status: query.status });
      if (query.verified === true) and.push({ "$studentProfile.verified_at$": { [Op.ne]: null } });
      if (query.verified === false) and.push({ "$studentProfile.verified_at$": null });
      if (query.q) {
        const like = likePattern(query.q);
        and.push({
          [Op.or]: [
            { "$user.name$": { [Op.iLike]: like } },
            { "$user.email$": { [Op.iLike]: like } },
            { "$studentProfile.matric_number$": { [Op.iLike]: like } },
          ],
        });
      }

      const { rows, count } = await Membership.findAndCountAll({
        where: { ...where, [Op.and]: and },
        include: studentInclude(university.id),
        order: parseSort(
          query.sort,
          { createdAt: "createdAt", name: ["user", "name"] },
          [["createdAt", "DESC"]],
        ),
        limit,
        offset,
        subQuery: false,
        distinct: true,
      });
      return { data: rows.map(toStudentListItem), page: { page, pageSize, total: count } };
    },
    {
      member: ADMIN,
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        /** true: enrolment confirmed; false: not yet (including no profile). */
        verified: t.Optional(t.BooleanString()),
        status: t.Optional(MembershipStatusSchema),
      }),
      response: pageOf(StudentListItemSchema),
      detail: {
        summary: "List the university's students",
        description: "`q` searches name, email and matric number. Sort by `createdAt` or `name`.",
      },
    },
  )

  .get(
    "/:id",
    async ({ university, params }) => {
      const membership = await Membership.findOne({
        where: { universityId: university.id, role: "student", userId: params.id },
        include: studentInclude(university.id),
      });
      if (!membership) throw notFound("This student");
      return { data: toStudentListItem(membership) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: dataOf(StudentListItemSchema),
      detail: { summary: "One student, by user id" },
    },
  )

  .post(
    "/:id/verify",
    async ({ user, university, meta, params }) => {
      const membership = await sequelize.transaction(async (transaction) => {
        const membership = await Membership.findOne({
          where: { universityId: university.id, role: "student", userId: params.id },
          include: studentInclude(university.id),
          transaction,
        });
        if (!membership) throw notFound("This student");
        const profile = membership.studentProfile;
        if (!profile) {
          throw conflict("PROFILE_INCOMPLETE", "This student hasn't filled in their profile yet.");
        }
        if (profile.verifiedAt) return membership;

        await profile.update({ verifiedAt: new Date(), verifiedById: user.id }, { transaction });
        await audit(
          { user, university, meta },
          {
            action: "student.verified",
            entityType: "student_profile",
            entityId: profile.id,
            changes: { matricNumber: profile.matricNumber },
          },
          transaction,
        );
        await notify(
          params.id,
          university.id,
          {
            type: "student.verified",
            title: "Your enrolment is confirmed",
            body: `The ${university.name} housing office has verified your student profile.`,
            link: "/profile",
          },
          transaction,
        );
        return membership;
      });
      return { data: toStudentListItem(membership) };
    },
    {
      member: ADMIN,
      params: IdParams,
      response: dataOf(StudentListItemSchema),
      detail: {
        summary: "Confirm a student's enrolment",
        description: "409 PROFILE_INCOMPLETE if they have no profile. Doing it twice is harmless.",
      },
    },
  );
