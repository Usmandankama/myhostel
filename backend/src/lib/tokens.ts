import { SignJWT, jwtVerify, errors as joseErrors } from "jose";
import { env } from "../config/env";

const secret = new TextEncoder().encode(env.jwtSecret);
const ISSUER = "myhostel-api";

/** Signs the access token the Next.js server sends as `Authorization: Bearer`. */
export async function signAccessToken(userId: string) {
  const expiresAt = new Date(Date.now() + env.accessTokenTtlDays * 24 * 60 * 60 * 1000);
  const accessToken = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(secret);
  return { accessToken, expiresAt };
}

/** Returns the user id and issue time, or null if the token is invalid or expired. */
export async function verifyAccessToken(token: string): Promise<{ userId: string; issuedAt: Date } | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, algorithms: ["HS256"] });
    if (!payload.sub || !payload.iat) return null;
    return { userId: payload.sub, issuedAt: new Date(payload.iat * 1000) };
  } catch (err) {
    if (err instanceof joseErrors.JOSEError) return null;
    throw err;
  }
}

// ---------- One-time tokens for email links ----------
// The raw token goes in the email link; only its SHA-256 hash is stored.

export function generateOneTimeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Buffer.from(bytes).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string) {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

// ---------- Passwords ----------

export const hashPassword = (password: string) => Bun.password.hash(password, { algorithm: "argon2id" });
export const verifyPassword = (password: string, hash: string) => Bun.password.verify(password, hash);

// A real hash to compare against when the email doesn't exist, so a failed login
// takes the same time whether or not the account exists.
let dummyHash: Promise<string> | undefined;
export const getDummyHash = () => (dummyHash ??= hashPassword("not-a-real-password"));
