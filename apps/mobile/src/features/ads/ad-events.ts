/**
 * Counting Frenz's own ads from the app: impressions and clicks go to the same RPCs the website's ingest uses
 * (`track_ad_events` for campaigns, `track_house_ad_events` for Frenz's feature cards), batched — one timeout, never an
 * interval — and sent at once when the app goes to the background. Fails quietly: an ad count never blocks the feed.
 */
import { randomUUID } from "expo-crypto";
import { AppState } from "react-native";

import { env } from "@/lib/env";
import { getAccessToken } from "@/lib/supabase";

import { ingestRequest, type AdEvent, type HouseEvent } from "./self-ads";

const WAIT_MS = 10_000;
let ads: AdEvent[] = [];
let house: HouseEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

async function send(fn: "track_ad_events" | "track_house_ad_events", rows: unknown[]): Promise<void> {
  if (!rows.length || !env.supabaseUrl || !env.supabaseAnonKey) return;
  const token = await getAccessToken().catch(() => null);
  const { url, init } = ingestRequest(env.supabaseUrl, env.supabaseAnonKey, fn, rows, token);
  await fetch(url, init).catch(() => undefined);
}

export function flushAdEvents(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const a = ads.splice(0, 50);
  const h = house.splice(0, 20);
  void send("track_ad_events", a);
  void send("track_house_ad_events", h);
  if (ads.length || house.length) timer = setTimeout(flushAdEvents, WAIT_MS);
}

function soon(): void {
  if (!listening) {
    listening = true;
    AppState.addEventListener("change", (s) => s !== "active" && flushAdEvents());
  }
  if (ads.length >= 20 || house.length >= 20) flushAdEvents();
  else timer ??= setTimeout(flushAdEvents, WAIT_MS);
}

export function trackAd(c: string, cr: string, t: AdEvent["t"], page: string): void {
  ads.push({ id: randomUUID(), c, cr, t, p: page, v: null, ts: Date.now() });
  soon();
}

export function trackHouse(slot: string, kind: HouseEvent["kind"]): void {
  house.push({ slot, kind });
  soon();
}
