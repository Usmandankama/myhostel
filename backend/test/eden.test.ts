// Checks the API through Eden Treaty, the typed client the frontend uses.
// If this file stops type-checking, the frontend's calls will break the same way.
import { treaty } from "@elysiajs/eden";
import { expect, test } from "bun:test";
import { app } from "../src/app";
import { PASSWORD, uniId } from "./helpers";

test("typed client: sign in, read /v1/me and a list", async () => {
  const anon = treaty(app);
  const { data: login, error } = await anon.auth.login.post({ email: "admin@demo.test", password: PASSWORD });
  expect(error).toBeNull();
  const accessToken: string = login!.data.accessToken;

  const client = treaty(app, {
    headers: { authorization: `Bearer ${accessToken}`, "x-university-id": await uniId("demo") },
  });
  const me = await client.v1.me.get();
  const role: "student" | "property_manager" | "uni_admin" | "platform_admin" = me.data!.data.memberships[0]!.role;
  expect(role).toBe("uni_admin");

  const students = await client.v1.students.get({ query: { page: 1, pageSize: 2, sort: "name" } });
  expect(students.data!.page.pageSize).toBe(2);

  const forbidden = await client.v1["audit-log"].get({ headers: { "x-university-id": crypto.randomUUID() } });
  expect(forbidden.error?.status).toBe(403);
  if (forbidden.error?.status === 403) {
    const code: string = forbidden.error.value.error.code;
    expect(code).toBe("NOT_A_MEMBER");
  }
});
