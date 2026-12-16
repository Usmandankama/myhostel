import { Elysia } from "elysia";
import { badRequest, forbidden, unauthorized } from "../lib/errors";
import { verifyAccessToken } from "../lib/tokens";
import { Membership, University, User, type Role } from "../models";

/**
 * Checks the bearer token and reloads the user on every request, so a disabled account or a
 * password reset takes effect at once.
 */
export async function authenticate(authorization: string | undefined): Promise<User> {
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  if (!match) throw unauthorized("Please sign in.", "TOKEN_MISSING");

  const claims = await verifyAccessToken(match[1]!);
  if (!claims) throw unauthorized("Your session has expired. Please sign in again.", "TOKEN_INVALID");

  const user = await User.findByPk(claims.userId);
  if (!user) throw unauthorized("Your session has expired. Please sign in again.", "TOKEN_INVALID");
  if (user.status !== "active") throw unauthorized("This account has been disabled.", "ACCOUNT_DISABLED");

  // JWT issue times have whole-second precision
  if (user.sessionsRevokedAt && claims.issuedAt.getTime() < Math.floor(user.sessionsRevokedAt.getTime() / 1000) * 1000) {
    throw unauthorized("Your session has expired. Please sign in again.", "TOKEN_REVOKED");
  }
  return user;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Loads the user's active membership in the university named by `X-University-Id`.
 * No membership, a revoked one or a suspended university returns 403.
 */
export async function resolveMembership(user: User, universityId: string | undefined, roles?: readonly Role[]) {
  if (!universityId || !UUID_RE.test(universityId)) {
    throw badRequest("UNIVERSITY_REQUIRED", "Choose a university first.", {
      "x-university-id": "Send the id of the selected university in the X-University-Id header.",
    });
  }
  const membership = await Membership.findOne({
    where: { userId: user.id, universityId, status: "active" },
    include: [{ model: University, as: "university", where: { status: "active" } }],
  });
  if (!membership) throw forbidden("You don't have access to this university.", "NOT_A_MEMBER");
  if (roles && !roles.includes(membership.role)) {
    throw forbidden("Your role can't do this.", "ROLE_NOT_ALLOWED");
  }
  return { membership, university: membership.university! };
}

/**
 * Route options:
 *   { signedIn: true }                  → adds `user`
 *   { member: "any" }                   → adds `user`, `membership`, `university` (needs X-University-Id)
 *   { member: ["uni_admin", ...] }      → the same, and only for those roles
 */
export const auth = new Elysia({ name: "auth" }).macro({
  signedIn: {
    async resolve({ headers }) {
      return { user: await authenticate(headers.authorization) };
    },
  },
  member: (allowed: readonly Role[] | "any") => ({
    async resolve({ headers }) {
      const user = await authenticate(headers.authorization);
      const { membership, university } = await resolveMembership(
        user,
        headers["x-university-id"],
        allowed === "any" ? undefined : allowed,
      );
      return { user, membership, university };
    },
  }),
});

/** Role groups used across routes. */
export const ADMIN = ["uni_admin"] as const satisfies readonly Role[];
export const STAFF = ["uni_admin", "property_manager"] as const satisfies readonly Role[];
export const STUDENT = ["student"] as const satisfies readonly Role[];
