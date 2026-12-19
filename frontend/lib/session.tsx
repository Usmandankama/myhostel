"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { readUniversityCookie, writeUniversityCookie } from "./cookies";

type MeBody = NonNullable<Awaited<ReturnType<typeof api.v1.me.get>>["data"]>["data"];
export type Membership = MeBody["memberships"][number];

interface Session {
  loading: boolean;
  user: MeBody["user"] | null;
  memberships: Membership[];
  /** The membership for the chosen university (X-University-Id). */
  current: Membership | null;
  role: string | null;
  isStaff: boolean;
  isAdmin: boolean;
  refresh: () => Promise<MeBody | null>;
  switchUniversity: (id: string) => void;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<MeBody | null>(null);
  const [uniId, setUniId] = useState<string>();

  const refresh = useCallback(async () => {
    const { data } = await api.v1.me.get();
    const body = data?.data ?? null;
    setMe(body);
    if (body) {
      const saved = readUniversityCookie();
      const pick = body.memberships.find((m) => m.universityId === saved) ?? body.memberships[0];
      if (pick && pick.universityId !== saved) writeUniversityCookie(pick.universityId);
      setUniId(pick?.universityId);
    }
    setLoading(false);
    return body;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const switchUniversity = useCallback((id: string) => {
    writeUniversityCookie(id);
    window.location.reload();
  }, []);

  const signOut = useCallback(async () => {
    await fetch("/session", { method: "DELETE" });
    window.location.href = "/";
  }, []);

  const current = me?.memberships.find((m) => m.universityId === uniId) ?? null;
  const role = current?.role ?? null;

  return (
    <SessionContext.Provider
      value={{
        loading,
        user: me?.user ?? null,
        memberships: me?.memberships ?? [],
        current,
        role,
        isStaff: role === "uni_admin" || role === "property_manager",
        isAdmin: role === "uni_admin",
        refresh,
        switchUniversity,
        signOut,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
