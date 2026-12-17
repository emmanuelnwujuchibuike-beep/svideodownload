import { FrenzsaveError, type FrenzsaveClient, type MeResponse } from "@frenzsave/sdk";
import { useCallback, useEffect, useState } from "react";

import { getApi } from "@/lib/api";

export type MeState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; me: MeResponse }
  | { status: "error"; code: string; message: string };

/** Plain-language copy per SDK error code (clients branch on code, never on message — docs/API.md). */
export function meErrorMessage(code: string): string {
  switch (code) {
    case "network":
      return "You're offline or Frenz can't be reached. Check your connection and try again.";
    case "timeout":
      return "Frenz took too long to answer. Try again.";
    case "rate_limited":
      return "Too many tries in a short time. Wait a moment and try again.";
    case "unauthorized":
      return "Your session has ended. Sign in again.";
    default:
      return "Your account couldn't be loaded. Try again.";
  }
}

export async function loadMe(api: FrenzsaveClient, signal?: AbortSignal): Promise<MeState> {
  try {
    return { status: "ready", me: await api.me(signal) };
  } catch (e) {
    const code = e instanceof FrenzsaveError ? e.code : "internal";
    return { status: "error", code, message: meErrorMessage(code) };
  }
}

/** GET /api/v1/app/me with the session's bearer token. Reloads whenever `sessionKey` changes. */
export function useMe(sessionKey: string | null, enabled: boolean) {
  const [nonce, setNonce] = useState(0);
  const key = `${sessionKey ?? "anon"}:${nonce}`;
  const [result, setResult] = useState<{ key: string; state: MeState } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    void loadMe(getApi(), ctrl.signal).then((next) => {
      if (!ctrl.signal.aborted) setResult({ key, state: next });
    });
    return () => ctrl.abort();
  }, [key, enabled]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const state: MeState = !enabled ? { status: "idle" } : result?.key === key ? result.state : { status: "loading" };
  return { state, reload };
}
