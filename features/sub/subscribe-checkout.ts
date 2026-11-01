"use client";

import { useCallback, useState } from "react";

export type SubscribeState = "idle" | "busy" | { error: string };

/**
 * The Subscribe button's one path to the existing checkout (POST /api/sub/checkout) — shared by the locked card in the
 * Exclusive feed and its blurred Reels viewer, so both start the same purchase. The price is recomputed on the server.
 */
export function useSubscribeCheckout() {
  const [state, setState] = useState<SubscribeState>("idle");
  const subscribe = useCallback(async (creatorId: string) => {
    setState("busy");
    const res = await fetch("/api/sub/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creatorId, returnPath: "/exclusive" }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (res?.status === 401) {
      window.location.href = "/login?next=/exclusive";
      return;
    }
    if (res?.ok && j?.url) {
      window.location.href = j.url;
      return;
    }
    setState({ error: j?.error ?? "Couldn't open the payment. Try again." });
  }, []);
  return { state, subscribe };
}
