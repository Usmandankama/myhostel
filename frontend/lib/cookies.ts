export const TOKEN_COOKIE = "mh_token";
/** Not httpOnly: the browser picks the university. */
export const UNI_COOKIE = "mh_uni";

export function readUniversityCookie() {
  if (typeof document === "undefined") return undefined;
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${UNI_COOKIE}=`))
    ?.split("=")[1];
}

export function writeUniversityCookie(id: string) {
  document.cookie = `${UNI_COOKIE}=${id}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
}
