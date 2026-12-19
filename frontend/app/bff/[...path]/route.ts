// Forwards the browser's calls to the API, the way the real Next.js server will:
// adds the bearer token and X-University-Id from cookies, and passes on the browser's IP and User-Agent.
// A successful /auth/login stores the access token in an httpOnly cookie.
import { cookies } from "next/headers";
import { TOKEN_COOKIE, UNI_COOKIE } from "@/lib/cookies";

const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

async function forward(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const route = path.join("/");
  const target = `${API_URL}/${route}${new URL(req.url).search}`;
  const jar = await cookies();

  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const token = jar.get(TOKEN_COOKIE)?.value;
  if (token) headers.set("authorization", `Bearer ${token}`);
  const universityId = jar.get(UNI_COOKIE)?.value;
  if (universityId) headers.set("x-university-id", universityId);
  headers.set("user-agent", req.headers.get("user-agent") ?? "");
  headers.set("x-forwarded-for", req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1");

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  let res: Response;
  try {
    res = await fetch(target, { method: req.method, headers, body: hasBody ? await req.arrayBuffer() : undefined });
  } catch {
    return Response.json(
      { error: { code: "API_UNREACHABLE", message: `The API at ${API_URL} isn't answering. Is it running?`, fields: {}, requestId: "" } },
      { status: 502 },
    );
  }

  const out = new Headers();
  for (const name of ["content-type", "x-request-id"]) {
    const value = res.headers.get(name);
    if (value) out.set(name, value);
  }

  if (route === "auth/login" && res.ok) {
    const body = await res.json();
    jar.set(TOKEN_COOKIE, body.data.accessToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(body.data.expiresAt),
    });
    return Response.json(body, { status: res.status, headers: out });
  }

  return new Response(res.body, { status: res.status, headers: out });
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
