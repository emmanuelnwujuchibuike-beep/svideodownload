"use client";

import { loadAdInventory } from "@/features/monetization/ad-inventory-client";
import { setVisitorPlace } from "@/lib/ads-platform/serving-state";
import type { VisitorPlace } from "@/lib/ads-platform/targeting";
import { mayServeSelf } from "@/lib/monetization/ad-inventory-shape";
import { cdnBucket } from "@/lib/net/cdn-bucket";
import { parseServingPayload, type ServingPayload } from "@/lib/ads-platform/serving-payload";

/**
 * The browser's copy of the self-serve serving payload.
 *
 * Request budget, by construction:
 *   · no live campaign anywhere      → 0 requests (the inventory, which every
 *                                      page already loads, says `self: false`)
 *   · campaigns live                 → 1 CDN-cached request per 5-minute
 *                                      bucket per TAB, shared by every
 *                                      placement on every page — moving between
 *                                      Download, Feed, Reels, AI and Stories
 *                                      re-uses it (memory, then sessionStorage
 *                                      across a reload)
 *   · rotation, no-repeat, targeting → 0 (lib/ads-platform/rotation.ts and
 *                                      adsForPage run on this copy)
 *
 * No timer, no polling, no Realtime: a newer bucket is fetched only when a
 * placement next ASKS after the bucket turned over.
 *
 * Fails EMPTY: any error is `null`, and a placement with `null` renders nothing.
 */

const STORE_KEY = "frenz.ads.self.v1";

let memo: { b: number; p: Promise<ServingPayload | null> } | null = null;
/** The last payload that resolved — read synchronously when a moment must decide NOW (Part 5). */
let resolved: ServingPayload | null = null;

function readStored(b: number): ServingPayload | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    const parsed = raw ? parseServingPayload(JSON.parse(raw)) : null;
    return parsed && parsed.b === b ? parsed : null;
  } catch {
    return null;
  }
}

function store(p: ServingPayload): void {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(p));
  } catch {
    /* private mode / quota — the in-memory copy still serves this document */
  }
}

const PLACE_KEY = "frenz.ads.place.v1";
let placeAsked = false;

/**
 * 0325: a targeted ad is live, so the shared payload needs this visitor's place. The existing per-visitor edge route answers
 * it (private, never cached), once per session and only then: with no targeted campaign this request is never made. A
 * failure leaves the place unknown, which shows untargeted ads only.
 */
async function learnPlace(p: ServingPayload | null): Promise<void> {
  if (!p || placeAsked || !Object.values(p.placements).some((x) => x.ads.some((a) => a.locs?.length))) return;
  placeAsked = true;
  try {
    const stored = sessionStorage.getItem(PLACE_KEY);
    if (stored) return setVisitorPlace(JSON.parse(stored) as VisitorPlace);
  } catch {
    /* private mode: ask below */
  }
  try {
    const r = await fetch("/api/analytics/context", { credentials: "omit" });
    if (!r.ok) return;
    const j = (await r.json()) as { country?: string | null; region?: string | null; city?: string | null };
    const place: VisitorPlace = { country: j.country ?? null, region: j.region ?? null, city: j.city ?? null };
    setVisitorPlace(place);
    try {
      sessionStorage.setItem(PLACE_KEY, JSON.stringify(place));
    } catch {
      /* the in-memory copy serves this document */
    }
  } catch {
    /* unknown: untargeted ads only */
  }
}

export function loadSelfAds(now: number = Date.now()): Promise<ServingPayload | null> {
  const b = cdnBucket(now);
  if (memo?.b === b) return memo.p;
  const stored = readStored(b);
  const p = (stored
    ? Promise.resolve(stored)
    : loadAdInventory().then((inv) =>
        !mayServeSelf(inv)
          ? null
          : fetch(`/api/ads/self?b=${b}`)
              .then((r) => (r.ok ? r.json() : null))
              .then(parseServingPayload)
              .then((payload) => {
                if (payload) store(payload);
                return payload;
              }),
      ).catch(() => null)
  ).then(async (payload) => {
    await learnPlace(payload);
    return payload;
  });
  memo = { b, p };
  void p.then((v) => {
    if (memo?.p === p) resolved = v;
  });
  return p;
}

/**
 * The payload already in hand, without a request — null until the first
 * `loadSelfAds` resolved, or when it resolved empty. A finished download decides
 * in the same tick whether a paid campaign takes the moment, so it cannot wait.
 * Stale buckets are fine here: `poolFor` re-checks every window to the second.
 */
export function peekSelfAds(): ServingPayload | null {
  return resolved;
}

/** Tests only. */
export function __resetSelfAds(): void {
  placeAsked = false;
  memo = null;
  resolved = null;
}
