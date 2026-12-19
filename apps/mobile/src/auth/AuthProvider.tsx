import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { clearAge } from "@/features/exclusive/age-store";
import { clearFeedCache } from "@/features/feed/feed-cache";
import { forgetSavedFeeds } from "@/features/feed/feed-disk";
import { clearStoryRings } from "@/features/stories/story-store";
import { getSupabase } from "@/lib/supabase";

import { signInWithApple, signInWithGoogle, type AuthResult } from "./oauth";

type Status = "loading" | "signed-in" | "signed-out" | "unconfigured";

interface AuthContextValue {
  status: Status;
  session: Session | null;
  signInWithEmail(email: string, password: string): Promise<AuthResult>;
  registerWithEmail(email: string, password: string): Promise<AuthResult & { needsConfirmation?: boolean }>;
  signInWithGoogle(): Promise<AuthResult>;
  signInWithApple(): Promise<AuthResult>;
  /** Clears the local session first; the server call never gates sign-out (docs/SECURITY.md). */
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const sb = getSupabase();
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>(sb ? "loading" : "unconfigured");

  useEffect(() => {
    if (!sb) return;
    let alive = true;
    sb.auth
      .getSession()
      .then(({ data }) => {
        if (!alive) return;
        setSession(data.session);
        setStatus(data.session ? "signed-in" : "signed-out");
      })
      .catch(() => alive && setStatus("signed-out"));
    const { data } = sb.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setStatus(next ? "signed-in" : "signed-out");
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [sb]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!sb) return { ok: false, message: "Sign-in isn't configured in this build." };
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (!error) return { ok: true };
      // Most FrenzSave accounts sign in with Google or an emailed code and never set a password.
      if (/invalid login credentials/i.test(error.message)) {
        return { ok: false, message: "Incorrect email or password. If you usually sign in with Google or an emailed code, your account has no password yet — use Continue with Google, or set a password on frenzsave.com in Account → Password." };
      }
      if (/captcha/i.test(error.message)) return { ok: false, message: "Password sign-in is blocked by the website's bot check for now. Use Continue with Google." };
      return { ok: false, message: error.message };
    },
    [sb],
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!sb) return { ok: false as const, message: "Sign-up isn't configured in this build." };
      const { data, error } = await sb.auth.signUp({ email: email.trim(), password });
      if (error) return { ok: false as const, message: error.message };
      // With email confirmation on, Supabase returns a user but no session until the link is opened.
      return { ok: true as const, needsConfirmation: !data.session };
    },
    [sb],
  );

  const signOut = useCallback(async () => {
    setSession(null);
    setStatus(sb ? "signed-out" : "unconfigured");
    // the signed-in feeds (in memory and on disk) are not the next person's
    clearFeedCache();
    forgetSavedFeeds();
    clearStoryRings();
    clearAge();
    // Local first (scope: "local" never waits on the network), so sign-out always works offline.
    await sb?.auth.signOut({ scope: "local" }).catch(() => undefined);
  }, [sb]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, signInWithEmail, registerWithEmail, signInWithGoogle, signInWithApple, signOut }),
    [status, session, signInWithEmail, registerWithEmail, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
