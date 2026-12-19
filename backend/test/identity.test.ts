import { beforeAll, describe, expect, test } from "bun:test";
import { sentMail } from "../src/lib/mailer";
import { Membership, Property } from "../src/models";
import { PASSWORD, call, login, tokenFromLastMail, uniId } from "./helpers";

let demo: string;
let second: string;
let admin: string;
let manager: string;
let student: string;

beforeAll(async () => {
  demo = await uniId("demo");
  second = await uniId("kolej-contoh");
  admin = await login("admin@demo.test");
  manager = await login("manager@demo.test");
  student = await login("student@demo.test");
});

describe("basics", () => {
  test("health and API docs", async () => {
    expect((await call("GET", "/health")).body).toEqual({ data: { ok: true } });
    const docs = await call("GET", "/openapi/json");
    expect(docs.status).toBe(200);
    expect(Object.keys(docs.body.paths)).toContain("/v1/me");
  });

  test("unknown route has the error shape and a request id", async () => {
    const res = await call("GET", "/v1/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
    expect(res.body.error.requestId).toMatch(/^req_/);
    expect(res.headers.get("x-request-id")).toBe(res.body.error.requestId);
  });

  test("validation errors map each field to a message", async () => {
    const res = await call("POST", "/auth/register", {
      body: { email: "not-an-email", password: "short", name: "", universitySlug: "demo" },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(["email", "password", "name"]));
  });
});

describe("sign-in", () => {
  test("wrong password and unknown email look the same", async () => {
    const wrong = await call("POST", "/auth/login", { body: { email: "admin@demo.test", password: "nope-nope" } });
    const unknown = await call("POST", "/auth/login", { body: { email: "ghost@demo.test", password: "nope-nope" } });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(unknown.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  test("unverified email is refused with EMAIL_NOT_VERIFIED", async () => {
    const res = await call("POST", "/auth/login", { body: { email: "new.student@demo.test", password: PASSWORD } });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  test("login returns user, token and expiry; email is case-insensitive", async () => {
    const res = await call("POST", "/auth/login", { body: { email: "Admin@Demo.TEST", password: PASSWORD } });
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe("admin@demo.test");
    expect(res.body.data.accessToken).toBeString();
    const days = (Date.parse(res.body.data.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
  });

  test("missing or bad token returns 401", async () => {
    expect((await call("GET", "/v1/me")).body.error.code).toBe("TOKEN_MISSING");
    const bad = await call("GET", "/v1/me", { token: "abc.def.ghi" });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("TOKEN_INVALID");
  });
});

describe("register, verify, reset", () => {
  const email = "fresh.student@demo.test";

  test("register sends a verification link; verifying allows sign-in", async () => {
    const res = await call("POST", "/auth/register", {
      body: { email, password: "s3cure-pass", name: "Fresh Student", universitySlug: "demo" },
    });
    expect(res.status).toBe(201);
    expect(res.body.data.user.emailVerified).toBe(false);

    const token = tokenFromLastMail(email);
    expect((await call("POST", "/auth/verify-email", { body: { token } })).status).toBe(200);
    // A link works once
    const again = await call("POST", "/auth/verify-email", { body: { token } });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe("INVALID_TOKEN");

    const t = await login(email, "s3cure-pass");
    const me = await call("GET", "/v1/me", { token: t });
    expect(me.body.data.memberships).toHaveLength(1);
    expect(me.body.data.memberships[0]).toMatchObject({ slug: "demo", role: "student" });
  });

  test("duplicate email and unknown university", async () => {
    const dup = await call("POST", "/auth/register", {
      body: { email, password: "s3cure-pass", name: "Again", universitySlug: "demo" },
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("EMAIL_TAKEN");
    const badUni = await call("POST", "/auth/register", {
      body: { email: "x@demo.test", password: "s3cure-pass", name: "X", universitySlug: "nowhere" },
    });
    expect(badUni.status).toBe(400);
    expect(badUni.body.error.fields.universitySlug).toBeString();
  });

  test("forgot-password answers the same for unknown emails", async () => {
    const before = sentMail.length;
    const res = await call("POST", "/auth/forgot-password", { body: { email: "ghost@demo.test" } });
    expect(res.status).toBe(200);
    expect(sentMail.length).toBe(before);
  });

  test("reset password signs out existing sessions", async () => {
    const oldToken = await login(email, "s3cure-pass");
    await call("POST", "/auth/forgot-password", { body: { email } });
    const token = tokenFromLastMail(email);
    // JWT issue times are in whole seconds
    await Bun.sleep(1100);
    expect((await call("POST", "/auth/reset-password", { body: { token, password: "new-pass-123" } })).status).toBe(200);

    const old = await call("GET", "/v1/me", { token: oldToken });
    expect(old.status).toBe(401);
    expect(old.body.error.code).toBe("TOKEN_REVOKED");
    const fresh = await login(email, "new-pass-123");
    expect((await call("GET", "/v1/me", { token: fresh })).status).toBe(200);
  });
});

describe("me and university", () => {
  test("/v1/me lists every membership", async () => {
    const res = await call("GET", "/v1/me", { token: manager });
    expect(res.body.data.memberships.map((m: any) => m.role).sort()).toEqual(["property_manager", "uni_admin"]);
  });

  test("PATCH /v1/me edits name and phone", async () => {
    const res = await call("PATCH", "/v1/me", { token: student, body: { phone: "+60111111111" } });
    expect(res.body.data.phone).toBe("+60111111111");
  });

  test("X-University-Id is required, and must be a membership", async () => {
    const none = await call("GET", "/v1/university", { token: student });
    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe("UNIVERSITY_REQUIRED");
    const other = await call("GET", "/v1/university", { token: student, uni: second });
    expect(other.status).toBe(403);
    expect(other.body.error.code).toBe("NOT_A_MEMBER");
    const ok = await call("GET", "/v1/university", { token: student, uni: demo });
    expect(ok.body.data).toMatchObject({ slug: "demo", timezone: "Asia/Kuala_Lumpur" });
  });
});

describe("student profiles", () => {
  test("only students have a profile", async () => {
    const res = await call("GET", "/v1/me/student-profile", { token: admin, uni: demo });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ROLE_NOT_ALLOWED");
  });

  test("edit profile; changing matric number clears verification", async () => {
    // Admin verifies the seeded student
    const studentId = (await call("GET", "/v1/me", { token: student })).body.data.user.id;
    const verified = await call("POST", `/v1/students/${studentId}/verify`, { token: admin, uni: demo });
    expect(verified.status).toBe(200);
    expect(verified.body.data.profile.verified).toBe(true);

    // The student is notified
    const notes = await call("GET", "/v1/notifications", { token: student, uni: demo });
    expect(notes.body.unreadCount).toBe(1);
    expect(notes.body.data[0].type).toBe("student.verified");

    const body = {
      matricNumber: "a21cs0099",
      programme: "Bachelor of Computer Science",
      gender: "female",
      emergencyContact: { name: "Rahim bin Ali", phone: "+60123334444", relationship: "Father" },
    };
    const res = await call("PUT", "/v1/me/student-profile", { token: student, uni: demo, body });
    expect(res.status).toBe(200);
    expect(res.body.data.matricNumber).toBe("A21CS0099");
    expect(res.body.data.verified).toBe(false);
  });

  test("students without a profile can't be verified", async () => {
    const list = await call("GET", "/v1/students?q=nur", { token: admin, uni: demo });
    expect(list.body.data).toHaveLength(1);
    const res = await call("POST", `/v1/students/${list.body.data[0].id}/verify`, { token: admin, uni: demo });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROFILE_INCOMPLETE");
  });

  test("student list filters, searches by matric and pages", async () => {
    const res = await call("GET", "/v1/students?q=A21CS0099&pageSize=5", { token: admin, uni: demo });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.page).toEqual({ page: 1, pageSize: 5, total: 1 });
    const unverified = await call("GET", "/v1/students?verified=false&sort=name", { token: admin, uni: demo });
    expect(unverified.body.page.total).toBeGreaterThanOrEqual(2);
    const badSort = await call("GET", "/v1/students?sort=-password", { token: admin, uni: demo });
    expect(badSort.status).toBe(400);
  });

  test("students can't list students", async () => {
    expect((await call("GET", "/v1/students", { token: student, uni: demo })).status).toBe(403);
  });
});

describe("notifications", () => {
  test("mark one and all read", async () => {
    const list = await call("GET", "/v1/notifications?unread=true", { token: student, uni: demo });
    const id = list.body.data[0].id;
    const one = await call("POST", `/v1/notifications/${id}/read`, { token: student, uni: demo });
    expect(one.body.data.read).toBe(true);
    const all = await call("POST", "/v1/notifications/read-all", { token: student, uni: demo });
    expect(all.body.data.updated).toBe(0);
    // Someone else's notification is not found
    expect((await call("POST", `/v1/notifications/${id}/read`, { token: admin, uni: demo })).status).toBe(404);
  });
});

describe("staff", () => {
  const email = "new.manager@demo.test";

  test("invite someone new; they set a password from the email", async () => {
    const propertyId = (await Property.findOne({ where: { name: "Residensi Taman Ilmu" } }))!.id;
    const res = await call("POST", "/v1/members", {
      token: admin,
      uni: demo,
      body: { email, name: "New Manager", role: "property_manager", propertyIds: [propertyId] },
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ role: "property_manager", invitePending: true, propertyIds: [propertyId] });

    const token = tokenFromLastMail(email);
    expect((await call("POST", "/auth/reset-password", { body: { token, password: "manager-pass" } })).status).toBe(200);
    const t = await login(email, "manager-pass");
    const me = await call("GET", "/v1/me", { token: t });
    expect(me.body.data.memberships[0]).toMatchObject({ role: "property_manager", propertyIds: [propertyId] });

    const again = await call("POST", "/v1/members", {
      token: admin,
      uni: demo,
      body: { email, name: "New Manager", role: "uni_admin" },
    });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_MEMBER");
  });

  test("admins can't change their own role", async () => {
    const adminId = (await call("GET", "/v1/me", { token: admin })).body.data.user.id;
    const res = await call("PATCH", `/v1/members/${adminId}`, { token: admin, uni: demo, body: { status: "revoked" } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CANNOT_CHANGE_SELF");
  });

  test("revoking access works at once; restoring brings it back", async () => {
    const t = await login(email, "manager-pass");
    const list = await call("GET", `/v1/members?q=${encodeURIComponent(email)}`, { token: admin, uni: demo });
    const id = list.body.data[0].id;

    const revoked = await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { status: "revoked" } });
    expect(revoked.body.data.status).toBe("revoked");
    expect((await call("GET", "/v1/university", { token: t, uni: demo })).status).toBe(403);

    await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { status: "active", role: "uni_admin" } });
    const back = await call("GET", "/v1/me", { token: t });
    expect(back.body.data.memberships[0]).toMatchObject({ role: "uni_admin", propertyIds: [] });
  });

  test("members list doesn't include students", async () => {
    const res = await call("GET", "/v1/members?pageSize=100", { token: admin, uni: demo });
    expect(res.body.data.every((m: any) => m.role !== "student")).toBe(true);
  });

  // Elysia fills an omitted optional t.UnionEnum with its first value; these guard against that.
  test("leaving out role and status filters lists every staff member", async () => {
    const list = await call("GET", `/v1/members?q=${encodeURIComponent(email)}`, { token: admin, uni: demo });
    const id = list.body.data[0].id;
    await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { status: "revoked" } });

    const all = await call("GET", "/v1/members?pageSize=100", { token: admin, uni: demo });
    expect(all.body.data.map((m: any) => m.role)).toEqual(expect.arrayContaining(["uni_admin", "property_manager"]));
    expect(all.body.data.find((m: any) => m.id === id)?.status).toBe("revoked");

    await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { status: "active" } });
  });

  test("a partial update leaves role and status alone", async () => {
    const list = await call("GET", `/v1/members?q=${encodeURIComponent(email)}`, { token: admin, uni: demo });
    const id = list.body.data[0].id;
    expect(list.body.data[0].role).toBe("uni_admin");

    const props = await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { propertyIds: [] } });
    expect(props.body.data).toMatchObject({ role: "uni_admin", status: "active" });

    await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { status: "revoked" } });
    const role = await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { role: "property_manager" } });
    expect(role.body.data).toMatchObject({ role: "property_manager", status: "revoked" });

    // Admins may edit their own properties, as long as role and status are left out
    const adminId = (await call("GET", "/v1/me", { token: admin })).body.data.user.id;
    const self = await call("PATCH", `/v1/members/${adminId}`, { token: admin, uni: demo, body: { propertyIds: [] } });
    expect(self.status).toBe(200);

    await call("PATCH", `/v1/members/${id}`, { token: admin, uni: demo, body: { status: "active", role: "uni_admin" } });
  });

  test("leaving out the status filter lists revoked students too", async () => {
    const studentId = (await call("GET", "/v1/me", { token: student })).body.data.user.id;
    await Membership.update({ status: "revoked" }, { where: { userId: studentId, universityId: demo } });
    try {
      const all = await call("GET", "/v1/students?pageSize=100", { token: admin, uni: demo });
      expect(all.body.data.find((s: any) => s.id === studentId)?.status).toBe("revoked");
      const active = await call("GET", "/v1/students?status=active&pageSize=100", { token: admin, uni: demo });
      expect(active.body.data.some((s: any) => s.id === studentId)).toBe(false);
    } finally {
      await Membership.update({ status: "active" }, { where: { userId: studentId, universityId: demo } });
    }
  });
});

describe("announcements", () => {
  test("managers can only post to their own properties", async () => {
    const res = await call("POST", "/v1/announcements", { token: manager, uni: demo, body: { title: "Hi", body: "All" } });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PROPERTY_NOT_ALLOWED");
  });

  test("admin creates, edits and deletes; students read", async () => {
    const created = await call("POST", "/v1/announcements", {
      token: admin,
      uni: demo,
      body: { title: "Water cut", body: "Saturday 9am to noon." },
    });
    expect(created.status).toBe(201);
    expect(created.body.data.author.name).toBe("Aisyah Admin");
    const id = created.body.data.id;

    const edited = await call("PATCH", `/v1/announcements/${id}`, { token: admin, uni: demo, body: { title: "Water cut (updated)" } });
    expect(edited.body.data.title).toBe("Water cut (updated)");

    const seen = await call("GET", "/v1/announcements", { token: student, uni: demo });
    expect(seen.body.data[0].title).toBe("Water cut (updated)");

    // Property-specific announcements are hidden from students for now
    await call("POST", "/v1/announcements", {
      token: admin,
      uni: demo,
      body: { title: "Block A only", body: "Lift maintenance.", propertyId: (await Property.findOne({ where: { name: "Residensi Taman Ilmu" } }))!.id },
    });
    const studentView = await call("GET", "/v1/announcements", { token: student, uni: demo });
    expect(studentView.body.data.some((a: any) => a.title === "Block A only")).toBe(false);

    expect((await call("DELETE", `/v1/announcements/${id}`, { token: admin, uni: demo })).status).toBe(200);
    expect((await call("DELETE", `/v1/announcements/${id}`, { token: admin, uni: demo })).status).toBe(404);
  });

  test("another university's announcement is not found", async () => {
    const managerAdmin = await call("POST", "/v1/announcements", {
      token: manager,
      uni: second,
      body: { title: "Kolej only", body: "Hello" },
    });
    expect(managerAdmin.status).toBe(201);
    const res = await call("PATCH", `/v1/announcements/${managerAdmin.body.data.id}`, {
      token: admin,
      uni: demo,
      body: { title: "Hijack" },
    });
    expect(res.status).toBe(404);
  });
});

describe("audit log", () => {
  test("records who did what, with request details", async () => {
    const res = await call("GET", "/v1/audit-log?pageSize=100", {
      token: admin,
      uni: demo,
      headers: { "user-agent": "test-agent", "x-forwarded-for": "203.0.113.9" },
    });
    expect(res.status).toBe(200);
    const actions = res.body.data.map((l: any) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "student.verified",
        "student_profile.updated",
        "member.invited",
        "member.revoked",
        "announcement.created",
        "announcement.deleted",
      ]),
    );
    const verified = res.body.data.find((l: any) => l.action === "student.verified");
    expect(verified.actor.email).toBe("admin@demo.test");
    expect(verified.requestId).toMatch(/^req_/);
    // Nothing from the other university
    expect(res.body.data.some((l: any) => l.changes?.title === "Kolej only")).toBe(false);
  });

  test("only admins read it", async () => {
    expect((await call("GET", "/v1/audit-log", { token: manager, uni: demo })).status).toBe(403);
  });
});
