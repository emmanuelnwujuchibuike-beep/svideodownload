import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/require-admin";
import { requireSensitiveAdmin } from "@/lib/admin/reauth";
import { getProTrialConfig, saveProTrialConfig } from "@/lib/trial/config";
import { PRO_TRIAL_GLOBAL_ENABLE_LOCKED } from "@/lib/trial/config-rules";
import { getTrialStats } from "@/lib/trial/engine";
import { trialPaystackKey } from "@/lib/trial/paystack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin → Pricing → Pro free trial (Phase 4C, owner-approved 2026-12-01).
 *   GET  — any admin: the saved configuration, real statistics, the caller's own account id (for "add my account" to
 *          the pilot) and whether a Paystack key of the right kind is present. Never a key, never card data.
 *   POST — SENSITIVE (fresh password, requireSensitiveAdmin): a configuration change, validated in full on the server,
 *          audited (before + after) and, for a duration change, applied to running trials (lib/trial/config.ts).
 * The global switch cannot be turned on in this phase (PRO_TRIAL_GLOBAL_ENABLE_LOCKED) — only the owner-only pilot.
 */
export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [config, stats, key] = await Promise.all([getProTrialConfig(), getTrialStats(), trialPaystackKey()]);
  return NextResponse.json(
    { config, stats, me: admin.id, paystack: { mode: key.mode, ready: key.ok, problem: key.ok ? null : key.reason }, globalLocked: PRO_TRIAL_GLOBAL_ENABLE_LOCKED },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const gate = await requireSensitiveAdmin();
  if (!gate.ok) return gate.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const patch = (body && typeof body === "object" && !Array.isArray(body) ? (body as { patch?: unknown }).patch : undefined) ?? null;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return NextResponse.json({ error: "Send { patch: { … } }." }, { status: 400 });
  const out = await saveProTrialConfig(patch, gate.user.id);
  if (!out.ok) return NextResponse.json({ error: out.errors[0] ?? "Invalid configuration.", errors: out.errors }, { status: out.status });
  return NextResponse.json({ ok: true, config: out.config, movedTrials: out.movedTrials });
}
