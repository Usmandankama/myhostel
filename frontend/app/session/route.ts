import { cookies } from "next/headers";
import { TOKEN_COOKIE, UNI_COOKIE } from "@/lib/cookies";

/** Sign out: forget the token and the chosen university. */
export async function DELETE() {
  const jar = await cookies();
  jar.delete(TOKEN_COOKIE);
  jar.delete(UNI_COOKIE);
  return new Response(null, { status: 204 });
}
