"use client";

import { useCallback, useState, type ReactNode } from "react";

import { SubscribePaySheet, type SubPayChoice } from "@/features/sub/subscribe-pay-sheet";

export type SubscribeState = "idle" | "busy" | { error: string };

/**
 * The Subscribe button's one path to the existing checkout (POST /api/sub/checkout) — shared by the locked card in the
 * Exclusive feed and its blurred Reels viewer, so both start the same purchase. The price is recomputed on the server.
 *
 * 🔴 Subscribe ASKS how to pay first (owner, 2026-11-05: "this subscribe button shouldn't automatically use paystack, it
 * should open option of paystack, Flutterwave and crypto"): `subscribe()` opens the choice (subscribe-pay-sheet.tsx) and
 * the caller renders `sheet`. A card rail goes to the checkout with that provider (the server honours the member's switch
 * among what it allows); crypto opens the wallet deposit with crypto picked and the price filled in.
 */
export function useSubscribeCheckout(): { state: SubscribeState; subscribe: (creatorId: string, totalCents?: number) => void; sheet: ReactNode } {
  const [state, setState] = useState<SubscribeState>("idle");
  const [choosing, setChoosing] = useState<{ creatorId: string; totalCents?: number } | null>(null);

  const pay = useCallback(async (creatorId: string, choice: SubPayChoice, totalCents?: number) => {
    if (choice === "crypto") {
      const q = new URLSearchParams({ method: "crypto", next: "/exclusive" });
      if (totalCents && totalCents > 0) q.set("amount", (totalCents / 100).toFixed(2));
      window.location.href = `/wallet/deposit?${q.toString()}`;
      return;
    }
    setState("busy");
    const res = await fetch("/api/sub/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creatorId, returnPath: "/exclusive", provider: choice }),
    }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (res?.status === 401) {
      window.location.href = "/login?next=/exclusive";
      return;
    }
    if (res?.ok && j?.url) {
      window.location.href = j.url;
      return;
    }
    setChoosing(null);
    setState({ error: j?.error ?? "Couldn't open the payment. Try again." });
  }, []);

  const subscribe = useCallback((creatorId: string, totalCents?: number) => {
    setState("idle");
    setChoosing({ creatorId, totalCents });
  }, []);

  const sheet = choosing ? (
    <SubscribePaySheet busy={state === "busy"} onClose={() => setChoosing(null)} onPick={(c) => void pay(choosing.creatorId, c, choosing.totalCents)} />
  ) : null;

  return { state, subscribe, sheet };
}
