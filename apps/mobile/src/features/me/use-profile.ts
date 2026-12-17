import { FrenzsaveError, type OwnProfile } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { getApi } from "@/lib/api";

export type ProfileState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; profile: OwnProfile }
  | { status: "error"; code: string; message: string };

function messageFor(code: string): string {
  if (code === "network") return "You're offline. Check your connection and try again.";
  if (code === "timeout") return "Frenz took too long to answer. Try again.";
  if (code === "unauthorized") return "Your session has ended. Sign in again.";
  if (code === "not_found") return "Pick a handle on frenzsave.com to finish your profile.";
  return "Your profile couldn't load. Try again.";
}

/** GET /api/v1/app/profile with the session's Bearer token. Reloads on sign-in changes and on reload(). */
export function useOwnProfile(sessionKey: string | null, enabled: boolean) {
  const [nonce, setNonce] = useState(0);
  const key = `${sessionKey ?? "anon"}|${nonce}`;
  const [loaded, setLoaded] = useState<{ key: string; state: ProfileState } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getApi()
      .profile()
      .then(
        (profile) => live && setLoaded({ key, state: { status: "ready", profile } }),
        (e: unknown) => {
          const code = e instanceof FrenzsaveError ? e.code : "internal";
          if (live) setLoaded({ key, state: { status: "error", code, message: messageFor(code) } });
        },
      );
    return () => {
      live = false;
    };
  }, [enabled, key]);

  const state: ProfileState = !enabled ? { status: "idle" } : loaded?.key === key ? loaded.state : loaded && loaded.state.status === "ready" ? loaded.state : { status: "loading" };
  return { state, reload: () => setNonce((n) => n + 1) };
}
