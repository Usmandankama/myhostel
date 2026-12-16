import { Elysia, t } from "elysia";
import { sequelize } from "../../db/sequelize";
import { badRequest, conflict, forbidden, unauthorized } from "../../lib/errors";
import { DateTime, Email, Ok, Password, dataOf, iso, ok, errorResponses } from "../../lib/http";
import { emails, sendMail } from "../../lib/mailer";
import { rateLimit, resetRateLimit } from "../../lib/rate-limit";
import { getDummyHash, hashPassword, signAccessToken, verifyPassword } from "../../lib/tokens";
import { requestMeta } from "../../middleware/request-meta";
import { Membership, University, User } from "../../models";
import { UserSchema, toUser } from "./schemas";
import { consumeToken, issueToken } from "./tokens.service";

const MINUTE = 60_000;

const normaliseEmail = (email: string) => email.trim().toLowerCase();
const findByEmail = (email: string) => User.findOne({ where: { email: normaliseEmail(email) } });

/**
 * Sign-in, registration, email verification and password reset. No token needed.
 * `POST /auth/login` is called only by NextAuth's `authorize()` on the Next.js server.
 */
export const authRoutes = new Elysia({ prefix: "/auth", tags: ["Auth"] })
  .use(requestMeta)
  .guard({ response: errorResponses })

  .post(
    "/register",
    async ({ body, set }) => {
      rateLimit(`register:${normaliseEmail(body.email)}`, 5, 15 * MINUTE);

      const university = await University.findOne({ where: { slug: body.universitySlug, status: "active" } });
      if (!university) {
        throw badRequest("VALIDATION_FAILED", "Check the highlighted fields.", {
          universitySlug: "No university with this code.",
        });
      }
      if (await findByEmail(body.email)) {
        throw conflict("EMAIL_TAKEN", "An account with this email already exists. Sign in instead.");
      }

      const { user, token } = await sequelize.transaction(async (transaction) => {
        const user = await User.create(
          {
            email: body.email,
            name: body.name.trim(),
            phone: body.phone?.trim() || null,
            passwordHash: await hashPassword(body.password),
          },
          { transaction },
        );
        await Membership.create({ userId: user.id, universityId: university.id, role: "student" }, { transaction });
        const token = await issueToken(user.id, "verify_email", transaction);
        return { user, token };
      });

      sendMail(emails.verifyEmail(user.email, user.name, token));
      set.status = 201;
      return { data: { user: toUser(user) } };
    },
    {
      body: t.Object({
        email: Email,
        password: Password,
        name: t.String({ minLength: 1, maxLength: 120 }),
        phone: t.Optional(t.String({ maxLength: 30 })),
        /** The university's slug, such as `demo`. */
        universitySlug: t.String({ minLength: 1, maxLength: 63 }),
      }),
      response: { 201: dataOf(t.Object({ user: UserSchema })) },
      detail: { summary: "Create a student account and send a verification email" },
    },
  )

  .post(
    "/login",
    async ({ body }) => {
      const limitKey = `login:${normaliseEmail(body.email)}`;
      rateLimit(limitKey, 10, 15 * MINUTE);

      const user = await findByEmail(body.email);
      // Compare against a dummy hash when there's no user, so timing doesn't reveal which emails exist
      const passwordOk = await verifyPassword(body.password, user?.passwordHash ?? (await getDummyHash()));
      if (!user || !user.passwordHash || !passwordOk) {
        throw unauthorized("Email or password is incorrect.", "INVALID_CREDENTIALS");
      }
      // Only reveal these once the password is right
      if (user.status !== "active") throw forbidden("This account has been disabled.", "ACCOUNT_DISABLED");
      if (!user.emailVerifiedAt) {
        throw forbidden("Confirm your email before signing in. Check your inbox for the link.", "EMAIL_NOT_VERIFIED");
      }

      resetRateLimit(limitKey);
      await user.update({ lastLoginAt: new Date() });
      const { accessToken, expiresAt } = await signAccessToken(user.id);
      return { data: { user: toUser(user), accessToken, expiresAt: iso(expiresAt) } };
    },
    {
      body: t.Object({ email: Email, password: t.String({ minLength: 1, maxLength: 128 }) }),
      response: dataOf(t.Object({ user: UserSchema, accessToken: t.String(), expiresAt: DateTime })),
      detail: {
        summary: "Check a password and issue an access token (NextAuth only)",
        description:
          "401 INVALID_CREDENTIALS for a wrong email or password. 403 EMAIL_NOT_VERIFIED or ACCOUNT_DISABLED once the password is right.",
      },
    },
  )

  .post(
    "/verify-email",
    async ({ body }) => {
      await sequelize.transaction(async (transaction) => {
        const { user } = await consumeToken(body.token, ["verify_email"], transaction);
        if (!user.emailVerifiedAt) await user.update({ emailVerifiedAt: new Date() }, { transaction });
      });
      return ok;
    },
    {
      body: t.Object({ token: t.String({ minLength: 10, maxLength: 200 }) }),
      response: Ok,
      detail: { summary: "Confirm an email address with the token from the link" },
    },
  )

  .post(
    "/resend-verification",
    async ({ body }) => {
      rateLimit(`resend:${normaliseEmail(body.email)}`, 3, 15 * MINUTE);
      const user = await findByEmail(body.email);
      // Same answer whether or not the account exists
      if (user && !user.emailVerifiedAt && user.passwordHash && user.status === "active") {
        const token = await issueToken(user.id, "verify_email");
        sendMail(emails.verifyEmail(user.email, user.name, token));
      }
      return ok;
    },
    {
      body: t.Object({ email: Email }),
      response: Ok,
      detail: { summary: "Send the verification email again" },
    },
  )

  .post(
    "/forgot-password",
    async ({ body }) => {
      rateLimit(`forgot:${normaliseEmail(body.email)}`, 3, 15 * MINUTE);
      const user = await findByEmail(body.email);
      // Same answer whether or not the account exists
      if (user && user.status === "active") {
        const token = await issueToken(user.id, "reset_password");
        sendMail(emails.resetPassword(user.email, user.name, token));
      }
      return ok;
    },
    {
      body: t.Object({ email: Email }),
      response: Ok,
      detail: { summary: "Email a password reset link (always answers ok)" },
    },
  )

  .post(
    "/reset-password",
    async ({ body }) => {
      await sequelize.transaction(async (transaction) => {
        const { user } = await consumeToken(body.token, ["reset_password", "invite"], transaction);
        if (user.status !== "active") throw forbidden("This account has been disabled.", "ACCOUNT_DISABLED");
        const now = new Date();
        await user.update(
          {
            passwordHash: await hashPassword(body.password),
            // The link went to their inbox, so the email is confirmed too
            emailVerifiedAt: user.emailVerifiedAt ?? now,
            // Sign out every existing session
            sessionsRevokedAt: now,
          },
          { transaction },
        );
      });
      return ok;
    },
    {
      body: t.Object({ token: t.String({ minLength: 10, maxLength: 200 }), password: Password }),
      response: Ok,
      detail: {
        summary: "Set a new password with the token from a reset or invite email",
        description: "Also confirms the email and signs out every existing session.",
      },
    },
  );

