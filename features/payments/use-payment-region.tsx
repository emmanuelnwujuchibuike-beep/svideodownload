"use client";

import { createElement, useCallback, useState, type ComponentType, type ReactNode } from "react";

import type { AfricaResult, RegionGateRequest, WorldResult } from "./region-gate";

export type { AfricaResult, RegionGateRequest, WorldResult };

type Gate = ComponentType<{ request: RegionGateRequest; onClose: () => void }>;

/*
  The region page is fetched with a plain import() when a member taps Pay — never next/dynamic: a dynamic() component
  counts as first paint and lib/perf/critical-css.ts would inline its CSS into every page a Pay button sits on (the
  landing page's Upgrade included). One module-level copy once loaded.
*/
let loaded: Gate | null = null;
const loadGate = (): Promise<Gate> => (loaded ? Promise.resolve(loaded) : import("./region-gate").then((m) => (loaded = m.RegionGate)));

/**
 * Every paid button's first step (owner 2026-12-11): `open({...})` shows the region page, `gate` renders it. The
 * caller says what Africa does (ask its server route for a Korapay checkout, with `region: "africa"`) and what the rest
 * of the world does (pay from the Frenz Coin wallet).
 */
export function usePaymentRegion(): { open: (request: RegionGateRequest) => void; gate: ReactNode } {
  const [state, setState] = useState<{ request: RegionGateRequest; Gate: Gate } | null>(null);
  const open = useCallback((request: RegionGateRequest) => {
    void loadGate().then((Gate) => setState({ request, Gate }));
  }, []);
  const close = useCallback(() => setState(null), []);
  const gate = state ? createElement(state.Gate, { request: state.request, onClose: close }) : null;
  return { open, gate };
}

/** POST a JSON body and read `{ url }` back — the Africa half of every flow. */
export async function postForCheckoutUrl(path: string, body: Record<string, unknown>): Promise<AfricaResult> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, region: "africa" }) }).catch(() => null);
  if (!res) return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  const j = (await res.json().catch(() => null)) as { url?: string; authorizationUrl?: string; error?: string; message?: string } | null;
  const url = j?.url ?? j?.authorizationUrl;
  if (res.ok && typeof url === "string" && url) return { ok: true, url };
  if (res.status === 401) return { ok: false, error: "Please sign in first." };
  // an advertiser route answers { error: code, message: words }, every other route { error: words }
  return { ok: false, error: j?.message ?? j?.error ?? "Couldn't open the payment. Try again." };
}

/** POST to a wallet-pay route — the Rest-of-the-world half. `insufficient` answers carry the shortfall. */
export async function postWalletPay(path: string, body: Record<string, unknown>, paidMessage: string): Promise<WorldResult> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { ok: false, error: "Couldn't reach the server. Nothing was charged." };
  const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; message?: string; reason?: string; neededCents?: number; availableCents?: number; facts?: { neededCents?: number; availableCents?: number } } | null;
  if (res.ok && j?.ok !== false) return { ok: true, message: paidMessage };
  if (res.status === 401) return { ok: false, error: "Please sign in first.", login: true };
  const words = j?.message ?? j?.error;
  const needed = j?.neededCents ?? j?.facts?.neededCents;
  if (j?.reason === "insufficient" || res.status === 402) return { ok: false, error: words ?? "Your wallet doesn't have enough Frenz Coin for this.", neededCents: needed, availableCents: j?.availableCents ?? j?.facts?.availableCents ?? 0 };
  return { ok: false, error: words ?? "Couldn't take the payment. Nothing was charged." };
}
