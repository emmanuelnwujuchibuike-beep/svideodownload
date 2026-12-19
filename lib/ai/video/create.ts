import { ONE_MINUTE_SECONDS, ONE_MINUTE_SEGMENT_SECONDS, ONE_MINUTE_SEGMENTS } from "@/lib/ai/kling/pricing";
import "server-only";

import { consumeFreeUse, getCharacterReplaceFreeEligibility, readDeviceId } from "@/lib/ai/character-replace/free-access";
import { calculateCredits } from "@/lib/ai/credits/engine";
import { creditDecisionView, decideCredits, getAiCreditEntitlement } from "@/lib/ai/credits/entitlement";
import { currentPeriods, reserveAiCredits } from "@/lib/ai/credits/store";
import { featureContext, featureRefusal, payAsYouGoRefusal } from "@/lib/ai/credits/feature-gate";
import { overMaxInput } from "@/lib/ai/credits/features";
import { consumeIncludedUse } from "@/lib/ai/credits/included";
import { walletShortfall } from "@/lib/ai/credits/units";
import type { AiEntitlement } from "@/lib/ai/entitlement";
import { AiJobError } from "@/lib/ai/errors";
import { releaseJobFunding } from "@/lib/ai/funding";
import { claimJobStart, createJob, stampJobProvider, transitionJob } from "@/lib/ai/job-store";
import { aiFeature, type AiFeatureDef } from "@/lib/ai/jobs";
import { submitKlingPipeline } from "@/lib/ai/kling/pipelines/submit";
import { klingCapability, klingPipeline, type KlingPipelineInputs, type KlingRunnableFeature } from "@/lib/ai/kling/pipelines/registry";
import { pipelineTarget } from "@/lib/ai/kling/pipelines/types";
import { klingConfigured } from "@/lib/ai/kling/client";
import { KLING_TIER_KEYS, type KlingPricingConfig, type KlingQuote } from "@/lib/ai/kling/pricing";
import type { AiSubject } from "@/lib/ai/subject";
import { subjectOwnerId } from "@/lib/ai/subject";
import { concurrencyLimitFor, getAiWalletBalanceCents, reserveAiWalletCharge } from "@/lib/ai/wallet/server";
import { freeVideoQualifies, type FreeVideoRequest } from "@/lib/ai/video/free-video";
import type { LandingSettings } from "@/lib/landing/settings";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  CREATING A KLING VIDEO JOB — the money sequence, shared; the work, not
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Part 5 §2 draws the line this file sits on: "Shared infrastructure is
 * allowed. Shared feature execution is NOT."
 *
 * What is SHARED here, because it is identical for every video tool and
 * duplicating it six times is how a refund path goes wrong in one copy:
 *
 *     the capability gate · the funding decision (credits → wallet) ·
 *     the reservation · the job row · the concurrency claim ·
 *     the transition to `processing` · the undo on every failure
 *
 * What is NOT shared, and never reaches this file:
 *
 *     what a feature's input is · how it is validated · what its request body
 *     looks like · which endpoint it goes to · which dimensions of it are
 *     billable
 *
 * All six of those live in `lib/ai/kling/pipelines/<feature>.ts`. This function
 * asks the pipeline and does as it is told. There is no `switch (feature)`
 * here, and a test asserts it.
 *
 * ── 🔴 THE ORDER, AND WHY IT IS THIS ORDER ─────────────────────────────────
 *
 *   1. gate      free, pure, no network. A feature the API cannot run is
 *                refused before anything is looked up. This is the Part 1
 *                audit's most expensive recorded bug — a capability check that
 *                existed but ran AFTER the charge, the download and the
 *                prepare.
 *   2. validate  the pipeline's own rules. Still free, still before money.
 *   3. quote     server-authoritative (§26). The client may SEND a quote; it is
 *                compared, never trusted, and a difference refuses with
 *                PRICE_CHANGED so the member re-confirms.
 *   4. reserve   credits first, then the wallet.
 *   5. row       created only once the money is held.
 *   6. submit    the pipeline builds and sends its own request.
 *   7. stamp     the task id lands in the shared idempotency column.
 *
 * Every failure after step 4 calls `releaseJobFunding`, which reads
 * `funding_source` off the row and runs the matching undo. A bespoke refund
 * here would be a second opinion about what was taken.
 */

export interface CreateKlingVideoResult {
  ok: true;
  jobId: string;
  quote: KlingQuote & { ok: true };
  funding: "credits" | "balance" | "free";
  balanceCents: number | null;
  credits: ReturnType<typeof creditDecisionView> | null;
}

export interface CreateKlingVideoOptions<K extends KlingRunnableFeature> {
  feature: K;
  input: KlingPipelineInputs[K];
  subject: AiSubject;
  clientRequestId: string;
  /** What the browser was last shown. Compared, never trusted (§26). */
  shownTotalCents?: number | null;
  /** The member asked to pay from the wallet even though credits would cover it. */
  preferWallet?: boolean;
  settings: LandingSettings;
  entitlement: AiEntitlement;
  isAdmin: boolean;
  /** Where Kling should report the outcome. */
  callbackUrl: string;
  /** Facts the worker measured, recorded on the row for the operator. Never billing input on their own. */
  sourceFacts?: Record<string, unknown>;
  /** The member's request — its device cookie and network decide the complimentary video's device rule. */
  request?: Request;
  /** The iPhone app: only the complimentary video may be made (lib/ai/ios-rule.ts) — never credits, included or wallet. */
  freeOnly?: boolean;
}

type Refusal = { ok: false; code: string; extra?: Record<string, unknown> };

const refuse = (code: string, extra?: Record<string, unknown>): Refusal => ({ ok: false, code, extra });

/** A one-minute request (four chained 15 s segments). */
function isOneMinute(input: unknown): boolean {
  const o = (input as { options?: { durationSeconds?: unknown } } | null)?.options;
  return o?.durationSeconds === ONE_MINUTE_SECONDS;
}

/** The same request, as the first 15 s segment. */
function asFirstSegment<T>(input: T): T {
  const i = input as unknown as { options?: Record<string, unknown> };
  return { ...i, options: { ...(i.options ?? {}), durationSeconds: ONE_MINUTE_SEGMENT_SECONDS } } as unknown as T;
}

export async function createKlingVideoJob<K extends KlingRunnableFeature>(opts: CreateKlingVideoOptions<K>): Promise<CreateKlingVideoResult | Refusal> {
  const { feature: featureId, subject, settings, entitlement } = opts;
  const pipeline = klingPipeline(featureId);
  // the model and path THIS request runs on (the member's choice of Kling model, 2026-12-05)
  const target = pipelineTarget(pipeline, opts.input);
  const featureDef: AiFeatureDef | null = aiFeature(pipeline.aiFeature);
  if (!featureDef) return refuse("FEATURE_UNAVAILABLE");
  const ownerId = subjectOwnerId(subject);
  if (!ownerId) return refuse("AUTH_REQUIRED");

  /*
    Admin preview (2026-10-06): an admin may make a one-minute video while the
    public switch is still off — the end-to-end check before members see it.
    Priced exactly as a member would be; only the switch is bypassed.
  */
  const pricing = effectiveKlingPricing(settings.frenzAiKlingPricing, { isAdmin: opts.isAdmin, feature: featureId, input: opts.input });
  const plans = settings.frenzAiPlans;

  /* ── 1 · the capability gate: free, and before anything else ───────────── */
  const capability = klingCapability(featureId, { configured: klingConfigured(), pricing });
  if (capability.state !== "available") {
    return refuse(capability.state === "unsupported" ? "FEATURE_UNAVAILABLE" : "PROVIDER_UNAVAILABLE", { error: capability.reason ?? undefined });
  }

  /* ── 2 · the feature's OWN validation ──────────────────────────────────── */
  const verdict = pipeline.validate(opts.input);
  if (!verdict.ok) {
    return refuse(verdict.kind === "unsupported" ? "FEATURE_UNAVAILABLE" : "INVALID_INPUT", { error: verdict.reason });
  }

  /* ── 3 · the price, decided HERE and nowhere else (§26) ────────────────── */
  const quote = pipeline.quote(opts.input, pricing);
  if (!quote.ok) return refuse("INVALID_INPUT", { error: quote.reason });
  /*
    🔴 The browser's number is compared, never believed. A member who was shown
    one price and would be charged another is asked again rather than silently
    charged the new one.
  */
  const walletCharge = videoCredits(quote, featureDef.id, pipeline.label, plans);
  if (typeof opts.shownTotalCents === "number" && opts.shownTotalCents !== quote.totalUsdCents) {
    return refuse("PRICE_CHANGED", { quote: publicKlingQuote(quote, walletCharge.creditsRequired) });
  }

  /* ── 3b · the admin feature table: this tier, this length (0185) ────────── */
  const fctx = await featureContext(ownerId, featureDef.id, plans);
  const barred = featureRefusal(fctx);
  if (barred) return refuse(barred.code, barred.extra);
  const ceiling = overMaxInput(fctx.policy, quote.seconds);
  if (ceiling !== null) return refuse("INVALID_INPUT", { error: `Videos can be up to ${ceiling} seconds right now.`, limit: "too_long", maxInputSeconds: ceiling });

  /* ── 4 · fund: the complimentary video, then credits, then the wallet ──── */
  /*
    🔴 THE COMPLIMENTARY VIDEO (owner, 2026-10-07): 3 s, 720p, no reference
    video — and once per DEVICE, not per account. Only a request that fits
    lib/ai/video/free-video.ts asks; anything else is priced as usual and never
    touches the allowance. The pool and the device rule are the AI studio's one
    pool (`grant_free_entitlement`: max free accounts per device / network).

    A request with NO device marker is never complimentary: the marker is what
    the device rule counts, so a browser without one (cookies cleared, a fresh
    private window) would otherwise be a new device every time. The video
    quote route plants it, so an ordinary visit always has one by now.
  */
  const cr = settings.frenzAiCharacterReplace;
  let complimentary = false;
  let freeGranted: number | null = null;
  // 🔴 only a pipeline that opts in (pipelines/types.ts `complimentary`) — the shape rule alone once qualified a Character Replace edit
  if (pipeline.complimentary && opts.request && subject.kind === "user" && !isOneMinute(opts.input) && freeVideoQualifies(opts.input as unknown as FreeVideoRequest).ok) {
    const deviceKnown = !cr.antiAbuse.deviceDetection || !!readDeviceId(opts.request);
    if (deviceKnown || opts.isAdmin) {
      const eligibility = await getCharacterReplaceFreeEligibility({ subject, config: cr, request: opts.request, isAdmin: opts.isAdmin, plans }).catch(() => null);
      complimentary = !!eligibility?.eligible && (eligibility.remainingFreeUses === null || eligibility.remainingFreeUses > 0);
      freeGranted = eligibility && eligibility.remainingFreeUses !== null ? eligibility.granted : null;
    }
  }

  // 🔴 the iPhone app spends nothing (App Store 3.1.1): the complimentary video or a refusal, before any money is looked at
  if (opts.freeOnly && !complimentary) return refuse("IOS_FREE_ONLY");

  // 0185: one of the month's included generations for this tier, before any credit is spent
  const included = !complimentary && fctx.includedRemaining > 0;

  let creditDecision: ReturnType<typeof decideCredits> | null = null;
  let useCredits = false;
  if (!complimentary && !included && plans.enabled) {
    const creditEntitlement = await getAiCreditEntitlement(ownerId, plans);
    if (creditEntitlement.plan) {
      creditDecision = decideCredits(creditEntitlement, { feature: featureDef.id, priceCents: quote.totalUsdCents, mode: "video", quality: quote.resolution, durationMs: Math.round(quote.billableSeconds * 1000), lines: [{ label: pipeline.label, cents: quote.totalUsdCents }] }, plans);
      if (creditDecision.affordable && !opts.preferWallet) useCredits = true;
      else if (!opts.preferWallet && plans.walletFallback !== "allow") {
        return refuse("CR_CREDITS_REQUIRED", { credits: creditDecisionView(creditDecision), walletFallback: plans.walletFallback, priceCents: quote.totalUsdCents });
      } else if (opts.preferWallet && plans.walletFallback === "off") {
        return refuse("CR_CREDITS_REQUIRED", { credits: creditDecisionView(creditDecision), walletFallback: plans.walletFallback, priceCents: quote.totalUsdCents });
      }
    }
  }

  const fundingKind: "free" | "credits" | "balance" = complimentary || included ? "free" : useCredits ? "credits" : "balance";
  const balanceBefore = useCredits || complimentary || included ? null : await getAiWalletBalanceCents(ownerId).catch(() => null);
  if (!useCredits && !complimentary && !included) {
    // 0185: the wallet may be closed for this feature — a plan's allowance only
    const closed = payAsYouGoRefusal(fctx);
    if (closed) return refuse(closed.code, { ...closed.extra, ...(creditDecision ? { credits: creditDecisionView(creditDecision) } : {}) });
    if (balanceBefore === null) return refuse("INTERNAL_ERROR");
    // 🔴 the wallet holds credits (0184): the comparison is credits to credits, never to the list price in cents
    if (balanceBefore < walletCharge.creditsRequired) {
      return refuse("CR_BALANCE_REQUIRED", walletShortfall(balanceBefore, walletCharge.creditsRequired, creditDecision ? { credits: creditDecisionView(creditDecision) } : {}));
    }
  }

  /* ── 5 · the row ───────────────────────────────────────────────────────── */
  const created = await createJob({
    subject,
    feature: featureDef,
    // A video tool's "source" is its request, not an upload: the size is the
    // billable seconds so the row carries something meaningful for the admin.
    source: { kind: "upload", size: Math.max(1, Math.round(quote.billableSeconds)), mimeType: "application/json", name: pipeline.label },
    clientRequestId: opts.clientRequestId,
  });
  if (!created.created) {
    // Idempotent: the same client request id gets the same job, unfunded twice.
    return { ok: true, jobId: created.row.id, quote, funding: fundingKind, balanceCents: balanceBefore, credits: creditDecision ? creditDecisionView(creditDecision) : null };
  }
  const job = created.row;
  const now = new Date().toISOString();

  const metadata = {
    ...(job.metadata ?? {}),
    tool: featureId,
    tool_id: featureId,
    request: opts.input,
    source_facts: opts.sourceFacts ?? null,
    quote,
    billing: complimentary
      ? { type: "FREE_TRIAL", normalPriceCents: quote.totalUsdCents, chargedCents: 0, freeEntitlementUsed: 1 }
      : included
      ? { type: "INCLUDED", normalPriceCents: quote.totalUsdCents, chargedCents: 0, tier: fctx.tier }
      : useCredits && creditDecision
      ? { type: "CREDITS", normalPriceCents: quote.totalUsdCents, chargedCents: 0, credits: creditDecision.estimate.creditsRequired, plan: creditDecision.plan }
      : { type: "PAID", normalPriceCents: quote.totalUsdCents, chargedCents: quote.totalUsdCents, credits: walletCharge.creditsRequired, unit: "CREDIT" },
    /*
      🔴 The plan says `kling`, and a job keeps its provider for ever. This is
      what `jobVendor()` reads to pick the adapter that polls and cancels it.
    */
    provider_plan: { id: "kling" as const, model: target.model, version: null, scope: featureId, providersVersion: settings.frenzAiProviders.version, decidedAt: now, test: opts.isAdmin && settings.frenzAiProviders.adminJobsAreTests },
    provider_cost_estimate: quote.providerCostUsdCents === null ? null : { totalUsdCents: quote.providerCostUsdCents, providerUnits: quote.providerUnits },
    endpoint: target.endpoint,
    audience: opts.isAdmin ? "admin" : entitlement.audience,
    ...(included ? { included_use: { feature: featureDef.id, periodKey: fctx.periodKey } } : {}),
    /*
      🔴 ONE MINUTE = A CHAIN (2026-10-06). Priced and charged as 60 s above;
      made as four 15 s segments. The worker finalizer reads this: after each
      segment it stores the clip, takes its LAST frame and submits the next
      segment from it (first_frame), and after the last it joins all four.
    */
    ...(isOneMinute(opts.input)
      ? { chain: { segments: ONE_MINUTE_SEGMENTS, segmentSeconds: ONE_MINUTE_SEGMENT_SECONDS, done: [] as string[], callbackUrl: opts.callbackUrl } }
      : {}),
  };

  const maxActive = concurrencyLimitFor(settings.frenzAiCharacterReplace, { audience: entitlement.audience, isAdmin: opts.isAdmin, policyMaxConcurrent: entitlement.maxConcurrent });
  const claim = await claimJobStart({
    jobId: job.id,
    userId: ownerId,
    feature: featureDef.id,
    maxActivePerUser: maxActive,
    maxActiveGlobal: settings.frenzAiCharacterReplace.limits.maxActiveJobsGlobal,
    maxPerDay: settings.frenzAiCharacterReplace.limits.maxJobsPerUserPerDay,
    chargedCents: useCredits || complimentary || included ? 0 : quote.totalUsdCents,
    metadata,
    funding: fundingKind,
    queue: false,
  });
  if (claim === "user_limit" || claim === "waiting") {
    await transitionJob(job.id, ["queued"], "cancelled", { completed_at: new Date().toISOString(), error_code: null });
    return refuse("CR_ACTIVE_LIMIT");
  }
  if (claim !== "claimed") {
    await transitionJob(job.id, ["queued"], "cancelled", { completed_at: new Date().toISOString(), error_code: null });
    return refuse(claim === "daily_limit" ? "CR_DAILY_LIMIT" : "CR_BUSY");
  }

  /* ── 6 · reserve, now that the row exists to attach it to ──────────────── */
  let reserved = false;
  try {
    if (complimentary) {
      // atomic in the database, one per job; refused when the allowance is gone (a race with another tab)
      const use = await consumeFreeUse({
        userId: ownerId,
        jobId: job.id,
        snapshot: { mode: featureId, quality: quote.resolution, durationMs: quote.seconds * 1000, totalCents: quote.totalUsdCents, currency: settings.frenzAiCurrency, feature: featureId, model: target.model } as unknown as Parameters<typeof consumeFreeUse>[0]["snapshot"],
        granted: freeGranted,
      });
      reserved = use.ok;
    } else if (included) {
      // atomic per member; refused when another tab took the month's last one between the read and now
      reserved = await consumeIncludedUse(ownerId, featureDef.id, fctx.periodKey, fctx.includedPerMonth);
    } else if (useCredits && creditDecision) {
      const reservation = await reserveAiCredits({ userId: ownerId, jobId: job.id, feature: featureDef.id, plan: creditDecision.plan!, estimate: creditDecision.estimate, dailyLimit: creditDecision.dailyLimit, weeklyLimit: creditDecision.weeklyLimit, periods: currentPeriods(plans), config: plans }).catch(() => null);
      /*
        🔴 `{ ok: false }` is a REFUSAL (another job took the day's last
        credits between the read and the lock). This was `!!reservation` —
        a refused reservation counted as reserved and the video ran unpaid.
      */
      reserved = !!reservation && reservation.ok;
    } else {
      /*
        ── 🔴 THE SNAPSHOT MUST CARRY THE WALLET'S CURRENCY ──────────────────

        Production, 2026-10-04. This passed `{ totalCents }` alone behind an
        `as unknown as` cast, so `snapshot.currency` was `undefined` — and
        `reserve_product_charge` declares `p_currency text default 'NGN'`.
        Every Kling video reservation was therefore written in NGN into a USD
        wallet. The two real Text to Video charges are the ONLY two NGN rows in
        the entire ledger.

        That is not a cosmetic label. `refund_product_charge` (0160) refuses to
        credit a refund whose row currency differs from the wallet's —
        deliberately, because paying NGN minor units back into a USD wallet
        would return ~1,335× the money. So the mis-currency made these charges
        PERMANENTLY unrefundable by code: the guard fired, wrote nothing, and
        returned the balance unchanged, which is why they survived every undo
        path even after the undo paths themselves were fixed.

        The currency is the operator's one setting — the same `frenzAiCurrency`
        the two video pages already price in.
      */
      const snapshot = {
        totalCents: quote.totalUsdCents,
        currency: settings.frenzAiCurrency,
        feature: featureId,
        model: target.model,
        seconds: quote.seconds,
        billableSeconds: quote.billableSeconds,
        resolution: quote.resolution,
        pricingVersion: quote.pricingVersion,
      };
      await reserveAiWalletCharge({ userId: ownerId, jobId: job.id, credits: walletCharge.creditsRequired, snapshot: { ...snapshot, creditBreakdown: walletCharge.breakdown, creditsConfigVersion: walletCharge.configVersion } });
      reserved = true;
    }
  } catch {
    reserved = false;
  }
  if (!reserved) {
    const code = complimentary || included ? "CR_FREE_UNAVAILABLE" : useCredits ? "CR_CREDITS_UNAVAILABLE" : "CR_BALANCE_REQUIRED";
    await transitionJob(job.id, ["acquiring", "processing", "queued"], "failed", { error_code: code, completed_at: new Date().toISOString() });
    return refuse(code);
  }

  /* ── 7 · the pipeline submits its OWN request ──────────────────────────── */
  const undo = async (code: string, detail: string) => {
    /*
      🔴 `releaseJobFunding` reads `funding_source` off the row and runs the
      matching undo. A bespoke refund here would be a second opinion about what
      was taken — and the recorded failure mode is releasing a daily allowance
      on a PAID job, which hands back a free run the member never spent.
    */
    const fresh = { ...job, funding_source: fundingKind } as typeof job;
    await releaseJobFunding({ job: fresh, subject, feature: featureDef.id, dailyLimit: 0, cause: "undo" }).catch(() => {});
    await transitionJob(job.id, ["queued", "acquiring", "processing"], "failed", { error_code: code, error_message: detail.slice(0, 2000), completed_at: new Date().toISOString() });
  };

  try {
    /*
      🔴 The provider is stamped BEFORE the submit, through the existing
      `stampJobProvider` — the same helper every other tool uses. It is a
      separate write because the column is guarded (`status in
      (acquiring, waiting)` and no prediction id yet), which is what stops a
      second submit re-stamping a job that already has one.
    */
    await stampJobProvider(job.id, "kling", target.model);
    // a one-minute job submits its FIRST 15 s segment; the rest follow from the worker
    const submission = await submitKlingPipeline({ feature: featureId, input: isOneMinute(opts.input) ? asFirstSegment(opts.input) : opts.input, jobId: job.id, callbackUrl: opts.callbackUrl });
    const moved = await transitionJob(
      job.id,
      ["queued", "acquiring"],
      "processing",
      {
        // The shared, provider-neutral idempotency column (§15). Kling's task id
        // lives here exactly as Replicate's and fal's did; the UNIQUE index on it
        // is what stops a duplicate callback finishing a job twice.
        replicate_prediction_id: submission.taskId,
        model: submission.model,
        model_version: null,
        started_at: new Date().toISOString(),
      },
      { predictionId: null },
    );
    if (!moved) {
      await undo("INTERNAL_ERROR", "the job could not be moved to processing after a successful submit");
      return refuse("INTERNAL_ERROR");
    }
  } catch (e) {
    const err = e instanceof AiJobError ? e : null;
    await undo(err?.code ?? "PROVIDER_ERROR", err?.detail ?? String(e));
    return refuse(err?.code ?? "PROVIDER_ERROR", { error: capability.reason ?? undefined });
  }

  return { ok: true, jobId: job.id, quote, funding: fundingKind, balanceCents: balanceBefore, credits: creditDecision ? creditDecisionView(creditDecision) : null };
}

/**
 * The pricing a request is quoted and charged with — the operator's, plus two
 * ADMIN PREVIEWS that let the owner run a tool end to end before members can:
 *
 *   · a one-minute video while the one-minute switch is off (2026-10-06);
 *   · Character Replace while its tiers are off (2026-10-19) — they ship off,
 *     and the approved paid test has to be runnable without opening the tool.
 *
 * Priced exactly as configured; only the switch is bypassed, and only for an
 * admin. Used by both /quote and /jobs so the two cannot disagree.
 */
export function effectiveKlingPricing(pricing: KlingPricingConfig, opts: { isAdmin: boolean; feature: string; input: unknown }): KlingPricingConfig {
  if (!opts.isAdmin) return pricing;
  let out = pricing;
  if (isOneMinute(opts.input) && !out.oneMinute.enabled) out = { ...out, oneMinute: { ...out.oneMinute, enabled: true } };
  if (opts.feature === "full_character") {
    const matrix = { ...out.matrix };
    for (const key of KLING_TIER_KEYS) if (key.startsWith("character_replace:")) matrix[key] = { ...matrix[key], enabled: true };
    out = { ...out, matrix };
  }
  return out;
}

/**
 * What a video costs in credits — the ONE engine, so the wallet charge, the
 * AI-plan allowance and the number on the page are the same figure (0184).
 */
export function videoCredits(q: KlingQuote & { ok: true }, featureId: string, label: string, plans: LandingSettings["frenzAiPlans"]) {
  return calculateCredits({ feature: featureId, priceCents: q.totalUsdCents, mode: "video", quality: q.resolution, durationMs: Math.round(q.billableSeconds * 1000), lines: [{ label, cents: q.totalUsdCents }] }, plans);
}

/** The quote as a browser may see it — no provider cost, no units, no margin. `credits` is what the member is charged. */
export function publicKlingQuote(q: KlingQuote & { ok: true }, credits?: number | null) {
  return {
    feature: q.feature,
    resolution: q.resolution,
    seconds: q.seconds,
    billableSeconds: q.billableSeconds,
    totalCents: q.totalUsdCents,
    credits: credits ?? null,
    pricingVersion: q.pricingVersion,
  };
}
