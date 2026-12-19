import { Elysia, t } from "elysia";
import { Op, type Transaction, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { audit, diff, notify } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { Email, IdParams, Ok, Uuid, dataOf, oneOf, likePattern, listQuery, ok, pageOf, paginate, parseSort, searchQuery, errorResponses } from "../../lib/http";
import { emails, sendMail } from "../../lib/mailer";
import { ADMIN, auth } from "../../middleware/auth";
import { requestMeta } from "../../middleware/request-meta";
import { Membership, STAFF_ROLES, User, type Role, type StaffRole } from "../../models";
import { assertPropertiesExist } from "../properties/access";
import { MemberSchema, MembershipStatusSchema, toMember } from "./schemas";
import { issueToken } from "./tokens.service";

const StaffRoleSchema = oneOf(STAFF_ROLES);
const roleLabel: Record<Role, string> = {
  student: "a student",
  property_manager: "a property manager",
  uni_admin: "a housing administrator",
  platform_admin: "a platform administrator",
};

/** A property manager's properties, checked to exist in the university. Other roles have none. */
async function propertyIdsFor(universityId: string, role: StaffRole, ids: string[] | undefined, transaction?: Transaction) {
  if (role !== "property_manager") return [];
  const unique = [...new Set(ids ?? [])];
  await assertPropertiesExist(universityId, unique, "propertyIds", transaction);
  return unique;
}

async function findStaff(universityId: string, userId: string, transaction?: Transaction) {
  return Membership.findOne({
    where: { universityId, userId, role: { [Op.in]: [...STAFF_ROLES] } },
    include: [{ model: User, as: "user", required: true }],
    transaction,
  });
}

/** Staff of the current university: housing administrators and property managers. */
export const memberRoutes = new Elysia({ prefix: "/members", tags: ["Staff"] })
  .use(requestMeta)
  .use(auth)
  .guard({ response: errorResponses })

  .get(
    "",
    async ({ university, query }) => {
      const { page, pageSize, limit, offset } = paginate(query);
      const where: WhereOptions = {
        universityId: university.id,
        role: query.role ?? { [Op.in]: [...STAFF_ROLES] },
      };
      const and: WhereOptions[] = [];
      if (query.status) and.push({ status: query.status });
      if (query.q) {
        const like = likePattern(query.q);
        and.push({ [Op.or]: [{ "$user.name$": { [Op.iLike]: like } }, { "$user.email$": { [Op.iLike]: like } }] });
      }
      const { rows, count } = await Membership.findAndCountAll({
        where: { ...where, [Op.and]: and },
        include: [{ model: User, as: "user", required: true }],
        order: parseSort(query.sort, { createdAt: "createdAt", name: ["user", "name"] }, [["user", "name", "ASC"]]),
        limit,
        offset,
        subQuery: false,
      });
      return { data: rows.map(toMember), page: { page, pageSize, total: count } };
    },
    {
      member: ADMIN,
      query: t.Object({
        ...listQuery,
        ...searchQuery,
        role: t.Optional(StaffRoleSchema),
        status: t.Optional(MembershipStatusSchema),
      }),
      response: pageOf(MemberSchema),
      detail: { summary: "List staff", description: "`q` searches name and email. Sort by `name` or `createdAt`." },
    },
  )

  .post(
    "",
    async ({ user, university, meta, body, set }) => {
      const email = body.email.trim().toLowerCase();
      const result = await sequelize.transaction(async (transaction) => {
        const propertyIds = await propertyIdsFor(university.id, body.role, body.propertyIds, transaction);
        let invitee = await User.findOne({ where: { email }, transaction });
        if (invitee) {
          const existing = await Membership.findOne({
            where: { userId: invitee.id, universityId: university.id },
            transaction,
          });
          if (existing?.status === "revoked") {
            throw conflict("MEMBERSHIP_REVOKED", "This person's access was revoked. Restore it from their staff entry instead.");
          }
          if (existing) throw conflict("ALREADY_MEMBER", "This person already belongs to this university.");
        }

        const isNewUser = !invitee;
        invitee ??= await User.create({ email, name: body.name.trim() }, { transaction });
        const membership = await Membership.create(
          { userId: invitee.id, universityId: university.id, role: body.role, propertyIds, invitedById: user.id },
          { transaction },
        );
        await audit(
          { user, university, meta },
          {
            action: "member.invited",
            entityType: "membership",
            entityId: membership.id,
            changes: { email, role: body.role, propertyIds },
          },
          transaction,
        );
        // People without a password get a link to choose one; everyone else just gets told
        const inviteToken = invitee.passwordHash ? null : await issueToken(invitee.id, "invite", transaction);
        if (!isNewUser) {
          await notify(
            invitee.id,
            university.id,
            { type: "member.added", title: `You've been added to ${university.name}`, body: `You're now ${roleLabel[body.role]}.` },
            transaction,
          );
        }
        membership.user = invitee;
        return { membership, invitee, inviteToken };
      });

      const { invitee, inviteToken } = result;
      sendMail(
        inviteToken
          ? emails.invite(invitee.email, invitee.name, university.name, roleLabel[body.role], inviteToken)
          : emails.addedToUniversity(invitee.email, invitee.name, university.name, roleLabel[body.role]),
      );
      set.status = 201;
      return { data: toMember(result.membership) };
    },
    {
      member: ADMIN,
      body: t.Object({
        email: Email,
        /** Used only when the person has no account yet. */
        name: t.String({ minLength: 1, maxLength: 120 }),
        role: StaffRoleSchema,
        /** Property managers only; ignored for other roles. */
        propertyIds: t.Optional(t.Array(Uuid, { maxItems: 200 })),
      }),
      response: { 201: dataOf(MemberSchema) },
      detail: {
        summary: "Invite a staff member",
        description:
          "Someone without an account gets an email to choose a password. 409 ALREADY_MEMBER or MEMBERSHIP_REVOKED if they already belong to this university.",
      },
    },
  )

  .patch(
    "/:id",
    async ({ user, university, meta, params, body }) => {
      const membership = await sequelize.transaction(async (transaction) => {
        const membership = await findStaff(university.id, params.id, transaction);
        if (!membership) throw notFound("This staff member");
        if (membership.userId === user.id && (body.role !== undefined || body.status !== undefined)) {
          throw conflict("CANNOT_CHANGE_SELF", "You can't change your own role or access. Ask another administrator.");
        }

        const role = body.role ?? (membership.role as StaffRole);
        const changes: Partial<Membership> = {};
        if (body.role !== undefined) changes.role = body.role;
        if (body.status !== undefined) changes.status = body.status;
        if (body.propertyIds !== undefined || body.role !== undefined) {
          changes.propertyIds = await propertyIdsFor(university.id, role, body.propertyIds ?? membership.propertyIds, transaction);
        }

        const changed = diff(membership.get(), changes, ["role", "status", "propertyIds"]);
        if (Object.keys(changed).length) {
          await membership.update(changes, { transaction });
          await audit(
            { user, university, meta },
            {
              action: changed.status ? (body.status === "revoked" ? "member.revoked" : "member.restored") : "member.updated",
              entityType: "membership",
              entityId: membership.id,
              changes: changed,
            },
            transaction,
          );
        }
        return membership;
      });
      return { data: toMember(membership) };
    },
    {
      member: ADMIN,
      params: IdParams,
      body: t.Object({
        role: t.Optional(StaffRoleSchema),
        propertyIds: t.Optional(t.Array(Uuid, { maxItems: 200 })),
        /** `revoked` removes their access at once; `active` restores it. */
        status: t.Optional(MembershipStatusSchema),
      }),
      response: dataOf(MemberSchema),
      detail: {
        summary: "Change a staff member's role or properties, or revoke their access",
        description: "`id` is the user id. 409 CANNOT_CHANGE_SELF for your own role or access.",
      },
    },
  )

  .post(
    "/:id/resend-invite",
    async ({ university, params }) => {
      const membership = await findStaff(university.id, params.id);
      if (!membership || membership.status !== "active") throw notFound("This staff member");
      const invitee = membership.user!;
      if (invitee.passwordHash) throw conflict("INVITE_ALREADY_ACCEPTED", "This person has already set up their account.");
      const token = await issueToken(invitee.id, "invite");
      sendMail(emails.invite(invitee.email, invitee.name, university.name, roleLabel[membership.role], token));
      return ok;
    },
    {
      member: ADMIN,
      params: IdParams,
      response: Ok,
      detail: { summary: "Send the invite email again with a fresh link" },
    },
  );
