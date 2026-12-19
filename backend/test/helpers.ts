import { app } from "../src/app";
import { sentMail } from "../src/lib/mailer";
import { signAccessToken } from "../src/lib/tokens";
import { Membership, StudentProfile, University, User, type Gender, type StaffRole } from "../src/models";

export const PASSWORD = "password123";

interface CallOptions {
  token?: string;
  uni?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Calls the API in-process and returns the status, JSON body and headers. */
export async function call(method: string, path: string, opts: CallOptions = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.uni) headers["x-university-id"] = opts.uni;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

export async function login(email: string, password = PASSWORD) {
  const res = await call("POST", "/auth/login", { body: { email, password } });
  if (res.status !== 200) throw new Error(`login ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken as string;
}

export async function uniId(slug: string) {
  return (await University.findOne({ where: { slug } }))!.id;
}

/** The token from the newest email sent to this address. */
export function tokenFromLastMail(to: string) {
  const mail = [...sentMail].reverse().find((m) => m.to === to);
  if (!mail) throw new Error(`no email sent to ${to}`);
  const match = mail.text.match(/token=([\w-]+)/);
  if (!match) throw new Error(`no token in email "${mail.subject}"`);
  return match[1]!;
}

/**
 * A new student in a university, signed in. With a gender they also get a profile,
 * verified unless `verified` is false.
 */
export async function createStudent(universityId: string, name: string, opts: { gender?: Gender; verified?: boolean } = {}) {
  const tag = crypto.randomUUID().slice(0, 8);
  const user = await User.create({ email: `${name.toLowerCase()}.${tag}@student.test`, name, emailVerifiedAt: new Date() });
  await Membership.create({ userId: user.id, universityId, role: "student" });
  if (opts.gender) {
    await StudentProfile.create({
      userId: user.id,
      universityId,
      matricNumber: `T${tag.toUpperCase()}`,
      programme: "Bachelor of Testing",
      gender: opts.gender,
      emergencyContactName: "Parent",
      emergencyContactPhone: "+60120000000",
      emergencyContactRelationship: "Parent",
      verifiedAt: opts.verified === false ? null : new Date(),
    });
  }
  return { id: user.id, token: (await signAccessToken(user.id)).accessToken };
}

/** A new staff member of a university, signed in. */
export async function createStaff(universityId: string, name: string, role: StaffRole, propertyIds: string[] = []) {
  const user = await User.create({ email: `${name.toLowerCase().replace(/\W+/g, ".")}.${crypto.randomUUID().slice(0, 8)}@staff.test`, name, emailVerifiedAt: new Date() });
  await Membership.create({ userId: user.id, universityId, role, propertyIds });
  return { id: user.id, token: (await signAccessToken(user.id)).accessToken };
}
