import { FrenzsaveError, type OwnProfile } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { getApi } from "@/lib/api";

export type ProfileState =
  | { status: "idle" }
  | { status: "loading" }
  // `limited`: the website hasn't got the full profile address yet (it ships with this branch), so only the
  // basic account details from /api/v1/app/me are known — no counts or grids are invented.
  | { status: "ready"; profile: OwnProfile; limited?: boolean }
  | { status: "error"; code: string; message: string };

function messageFor(code: string): string {
  if (code === "network")
    return "You're offline. Check your connection and try again.";
  if (code === "timeout") return "Frenz took too long to answer. Try again.";
  if (code === "unauthorized") return "Your session has ended. Sign in again.";
  if (code === "not_found")
    return "Pick a handle on frenzsave.com to finish your profile.";
  return "Your profile couldn't load. Try again.";
}

/** Account details from /api/v1/app/me, shaped as a profile with nothing made up: empty lists, zero counts that are never shown. */
export async function basicProfile(): Promise<OwnProfile | null> {
  const me = await getApi().me();
  if (!me.authenticated || !me.userId || !me.handle) return null;
  return {
    id: me.userId,
    handle: me.handle,
    displayName: me.profile?.displayName ?? me.handle,
    bio: null,
    website: null,
    avatarUrl: me.profile?.avatarUrl ?? null,
    bannerUrl: null,
    isVerified: me.profile?.isVerified ?? false,
    plan: me.plan,
    typeLabel: null,
    location: null,
    joinedAt: "",
    stats: { posts: 0, followers: 0, following: 0, likes: 0 },
    posts: [],
    saved: [],
  };
}

/** GET /api/v1/app/profile with the session's Bearer token. Reloads on sign-in changes and on reload(). */
export function useOwnProfile(sessionKey: string | null, enabled: boolean) {
  const [nonce, setNonce] = useState(0);
  const key = `${sessionKey ?? "anon"}|${nonce}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    state: ProfileState;
  } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getApi()
      .profile()
      .then(
        (profile) =>
          live && setLoaded({ key, state: { status: "ready", profile } }),
        async (e: unknown) => {
          const code = e instanceof FrenzsaveError ? e.code : "internal";
          // The live website may not have the profile address yet: fall back to the basic account details.
          if (
            code !== "network" &&
            code !== "timeout" &&
            code !== "unauthorized"
          ) {
            const basic = await basicProfile().catch(() => null);
            if (basic) {
              if (live)
                setLoaded({
                  key,
                  state: { status: "ready", profile: basic, limited: true },
                });
              return;
            }
          }
          if (live)
            setLoaded({
              key,
              state: { status: "error", code, message: messageFor(code) },
            });
        },
      );
    return () => {
      live = false;
    };
  }, [enabled, key]);

  const state: ProfileState = !enabled
    ? { status: "idle" }
    : loaded?.key === key
      ? loaded.state
      : loaded && loaded.state.status === "ready"
        ? loaded.state
        : { status: "loading" };
  return { state, reload: () => setNonce((n) => n + 1) };
}
