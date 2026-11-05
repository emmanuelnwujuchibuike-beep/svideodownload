"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { readIdentity, writeIdentity } from "@/lib/auth/identity-cache";
import type { BillingPlan } from "@/lib/monetization/types";

/**
 * Single source of the current visitor's plan/entitlements on the client.
 * Fetches `/api/me` once and memoises it process-wide so badges, premium UI and
 * gating don't each hit the endpoint. Optimistic default: free, not premium.
 */
export interface Entitlements {
  plan: BillingPlan;
  isPremium: boolean;
  isBusiness: boolean;
  showAds: boolean;
  handle: string | null;
  /** Signed in, and the profile read answered with no handle yet — onboarding isn't finished (/api/me's `needsHandle`). */
  needsHandle: boolean;
  /** The real Frenz profile picture (profiles.avatar_url) — NOT the auth record's own user_metadata.avatar_url, which is only ever set by an OAuth provider and can be stale/absent even when a real profile picture is set. */
  avatarUrl: string | null;
  /** profiles.display_name — for the header profile menu's identity card. */
  displayName: string | null;
  /** profiles.is_verified — the blue tick, cosmetic only; never an authorization signal. */
  verified: boolean;
  /** Frenz Coin is switched on (Part 5) — shows the wallet entry points. Display only; every coin route checks again. */
  frenzCoin: boolean;
  ready: boolean;
}

const FREE: Omit<Entitlements, "ready"> = {
  plan: "free",
  isPremium: false,
  isBusiness: false,
  showAds: true,
  handle: null,
  needsHandle: false,
  avatarUrl: null,
  displayName: null,
  verified: false,
  frenzCoin: false,
};

let cache: Omit<Entitlements, "ready"> | null = null;
let inflight: Promise<void> | null = null;

/**
 * The resolved entitlements, for code that is not a React component.
 *
 * The download manager is a plain module — it has to know the plan to enforce
 * the storage ceiling (features/downloads/manager.ts), and it cannot call a
 * hook to find out.
 *
 * 🔴 Returns null until `/api/me` has answered, and callers MUST fail open on
 * null. An unresolved plan is "we do not know yet", and treating that as "free"
 * would gate a paying customer out of a download they have paid for — the
 * expensive direction of a guess this module has been careful about since the
 * signed-out fast path was added.
 */
/** Every mounted useEntitlements(), so an identity change reaches them all at once. */
const listeners = new Set<(v: Omit<Entitlements, "ready">) => void>();

/**
 * The member just changed their own identity (owner, 2026-11-05: "when I change username and want to go back to the
 * profile page immediately it always shows page not found unless I go out of the app and come back in"). The handle
 * was cached for the whole app session and on the device, so the profile tab kept the OLD address. This rewrites both
 * and repaints every component reading it — the next tap goes to the new address.
 */
export function updateIdentity(patch: Partial<Pick<Entitlements, "handle" | "avatarUrl" | "displayName">>): void {
  if (!cache) return;
  cache = { ...cache, ...patch };
  writeIdentity({ handle: cache.handle, avatarUrl: cache.avatarUrl, displayName: cache.displayName });
  for (const l of listeners) l(cache);
}

export function readEntitlements(): Omit<Entitlements, "ready"> | null {
  return cache;
}

/**
 * Whether a Supabase auth cookie is present.
 *
 * ── Why this is worth a synchronous check ─────────────────────────────────────
 *
 * A signed-out visitor cannot be premium, so their entitlements are knowable
 * without asking the server: free, ads on. The `/api/me` round trip to Paris
 * (200-300 ms) is pure latency for them, and it is the gate every ad component
 * waits on before it will render — so skipping it is most of why ads showed up
 * late for the visitors who see the most of them (signed-out downloader
 * traffic).
 *
 * The cookie is deliberately readable from JS (see `cookie-options.ts` — the
 * browser Supabase client needs it), so this is a real, cheap signal. It only
 * ever SKIPS the fetch when the cookie is absent; any cookie at all falls
 * through to the authoritative `/api/me`, so a stale or malformed cookie cannot
 * hide a real plan.
 *
 * The test itself is `hasAuthCookie` in lib/auth/has-auth-cookie.ts (moved
 * 2026-10-05), shared with the inbox and the nav warm-up so all three read the
 * session the same way.
 */

export function useEntitlements(): Entitlements {
  const [value, setValue] = useState<Omit<Entitlements, "ready">>(cache ?? FREE);
  const [ready, setReady] = useState<boolean>(cache !== null);

  // Paint the last-known handle/avatar immediately on a COLD start (a relaunched
  // PWA has an empty module cache, so the profile button otherwise renders a
  // placeholder until /api/me answers — owner, 2026-07-16: "the bottom nav
  // profile button still reloads on back swiped"). Identity only: `plan`/
  // `showAds` stay at the FREE default until the real fetch lands, so a stale
  // disk value can never hide an ad. `ready` is deliberately NOT set from this —
  // gating logic still waits for the truth; only the pixels come early.
  useEffect(() => {
    listeners.add(setValue);
    return () => {
      listeners.delete(setValue);
    };
  }, []);

  useEffect(() => {
    if (cache !== null) return;
    const seed = readIdentity();
    if (seed) setValue((v) => (v.handle || v.avatarUrl ? v : { ...v, ...seed }));
  }, []);

  useEffect(() => {
    if (cache !== null) {
      setValue(cache);
      setReady(true);
      return;
    }
    /*
      Signed-out fast path: no auth cookie means no session means free, resolved
      here without a round trip. Every ad component gates on `ready`, so this is
      what lets an ad render as soon as the page hydrates instead of one
      Paris round trip later.
    */
    if (!hasAuthCookie()) {
      cache = FREE;
      setValue(FREE);
      setReady(true);
      return;
    }

    let alive = true;
    inflight ??= fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const plan = (d?.plan as BillingPlan) ?? "free";
        cache = {
          plan,
          isPremium: plan !== "free",
          isBusiness: plan === "business",
          showAds: d?.showAds ?? true,
          handle: (d?.handle as string | null) ?? null,
          needsHandle: d?.needsHandle === true,
          avatarUrl: (d?.avatarUrl as string | null) ?? null,
          displayName: (d?.displayName as string | null) ?? null,
          verified: Boolean(d?.verified),
          frenzCoin: d?.frenzCoin === true,
        };
        // Persist identity for the next cold start's first frame.
        writeIdentity({ handle: cache.handle, avatarUrl: cache.avatarUrl, displayName: cache.displayName });
      })
      .catch(() => {
        cache = FREE;
      })
      .finally(() => {
        inflight = null;
      });

    void inflight.then(() => {
      if (alive && cache) {
        setValue(cache);
        setReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  /*
    🔴 THE HYDRATION PASS RENDERS WHAT THE SERVER DID (owner, 2026-10-14: "the
    history page white flash on first entry is still happening").

    The server always renders FREE with `ready` false — it has no `cache`. But
    `cache` is module state: on a cold load the shell outside a page's Suspense
    boundary hydrates first, its effect fills `cache`, and a component inside
    the boundary then hydrated with `ready` already true. On /history that made
    the download-history ad render a <div> where the server HTML had none —
    React error #418 — and React threw the server HTML away and re-rendered the
    page: the content blinked out on entry. `useSyncExternalStore`'s server
    snapshot is used exactly for the hydration pass, so that pass matches the
    server; React re-renders with the real values right after. A component
    mounted by a client navigation never takes this path and stays instant.
  */
  const hydrating = useSyncExternalStore(noopSubscribe, notHydrating, isHydrating);
  if (hydrating) return { ...FREE, ready: false };
  return { ...value, ready };
}

const noopSubscribe = () => () => {};
const notHydrating = () => false;
const isHydrating = () => true;
