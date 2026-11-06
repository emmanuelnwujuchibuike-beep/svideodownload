import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import { z } from "zod";

import { RELAY_KEY_HEADER, RELAY_MARKER_HEADER, RELAY_MARKER_VALUE, relayCallAllowed } from "@/lib/flutterwave/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FLUTTERWAVE_BASE = "https://api.flutterwave.com/v3";
const UPSTREAM_TIMEOUT_MS = 15_000;

const schema = z
  .object({
    method: z.enum(["GET", "POST", "PUT"]),
    path: z.string().min(1).max(1000),
    body: z.unknown().optional(),
  })
  .strict();

const sameSecret = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * POST /api/internal/flutterwave-relay: the worker's half of the fixed-IP route (lib/flutterwave/relay.ts).
 *
 * Runs ONLY on the worker (no DOWNLOAD_WORKER_URL) and fails closed without WORKER_SECRET, unlike the softer internal
 * routes, because money moves through it. Flutterwave's answer is passed back untouched and marked; every refusal or
 * failure here is unmarked, so the caller reads it as UNKNOWN and never as Flutterwave declining. The key and the body
 * are never logged.
 */
export async function POST(request: Request) {
  if ((process.env.DOWNLOAD_WORKER_URL ?? "").trim()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const secret = process.env.WORKER_SECRET ?? "";
  if (!secret) return NextResponse.json({ error: "relay_not_configured" }, { status: 503 });
  if (!sameSecret(request.headers.get("x-worker-secret") ?? "", secret)) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const key = request.headers.get(RELAY_KEY_HEADER) ?? "";
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!key || !parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const { method, path, body } = parsed.data;
  if (!relayCallAllowed(method, path)) return NextResponse.json({ error: "call_not_allowed" }, { status: 400 });

  try {
    const res = await fetch(`${FLUTTERWAVE_BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: "no-store",
    });
    const text = await res.text();
    return new Response(text, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "no-store", [RELAY_MARKER_HEADER]: RELAY_MARKER_VALUE },
    });
  } catch (e) {
    // the outcome is unknown: Flutterwave may have received it
    console.error("[flutterwave-relay] upstream failed", { method, path: path.split("?", 1)[0], error: e instanceof Error ? e.name : "unknown" });
    return NextResponse.json({ error: "upstream_failed" }, { status: 504 });
  }
}
