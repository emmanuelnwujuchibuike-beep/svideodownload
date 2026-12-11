import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { summarizeCharacterReplaceJobs, type CharacterReplaceAdminJob } from "../admin-job-view";
import { aiNotificationCopy } from "../notification-copy";
import { FINALIZE_BACKOFF_MS, FINALIZE_LEASE_SECONDS, FINALIZE_MAX_ATTEMPTS, finalizeBackoffMs, isTransientFinalizeFailure } from "./finalize-policy";
import { createCharacterReplaceJobSchema } from "./start-schema";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  CHARACTER REPLACE — PART 5: background jobs, push, reliable completion
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The pure policy is tested directly. The wiring — which function is called
 * before which, which predicate the claim carries, what the cron requires —
 * is tested by reading the source, the way every other wiring test in this
 * project does, so a refactor that quietly drops a guarantee goes red here
 * rather than in production at three in the morning.
 */
const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

/* ───────────────────────── the retry policy (§10–§11) ───────────────────── */

describe("finalization retry policy — bounded, backed off, only for OUR failures", () => {
  it("three attempts inside the provider's one-hour output window, a lease shorter than a stall deadline", () => {
    expect(FINALIZE_MAX_ATTEMPTS).toBe(3);
    expect(FINALIZE_LEASE_SECONDS).toBeLessThanOrEqual(20 * 60);
    const total = FINALIZE_BACKOFF_MS.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThan(60 * 60_000);
  });

  it("backs off longer after each failure and never throws on an odd attempt number", () => {
    expect(finalizeBackoffMs(1)).toBe(60_000);
    expect(finalizeBackoffMs(2)).toBe(5 * 60_000);
    expect(finalizeBackoffMs(9)).toBe(5 * 60_000);
    expect(finalizeBackoffMs(0)).toBe(60_000);
  });

  it("storage and worker failures retry; a wrong or expired provider file does not", () => {
    expect(isTransientFinalizeFailure("FINAL_UPLOAD_FAILED", "bucket said no")).toBe(true);
    expect(isTransientFinalizeFailure("AI_FINALIZATION_FAILED", "TypeError: x")).toBe(true);
    expect(isTransientFinalizeFailure("INVALID_AI_OUTPUT", "download: Error: the provider's download stalled or exceeded its budget")).toBe(true);
    expect(isTransientFinalizeFailure("INVALID_AI_OUTPUT", "download: Error: download failed: 404")).toBe(false);
    expect(isTransientFinalizeFailure("INVALID_AI_OUTPUT", "download: Error: download failed: 410")).toBe(false);
    expect(isTransientFinalizeFailure("INVALID_AI_OUTPUT", "the provider's output has no readable video stream")).toBe(false);
    expect(isTransientFinalizeFailure("INVALID_AI_OUTPUT", "expected about 3000 ms, the output is 900 ms")).toBe(false);
  });
});

/* ───────────────────────── the finalizer's order of operations ──────────── */

describe("the finalizer — a lease, and nobody is told 'ready' before the file is ours", () => {
  const s = src("server/services/ai-character-replace-finalize-service.ts");

  it("claims through the lease, not a bare status transition", () => {
    // 0166: the budget is the operator's (AI → Processing → Automatic retries), the constant its default
    expect(s).toContain("const maxAttempts = finalizeMaxAttempts(await getLandingSettings().then((s) => s.frenzAiCharacterReplace).catch(() => null));");
    expect(s).toContain("claimFinalization(jobId, { leaseSeconds: FINALIZE_LEASE_SECONDS, maxAttempts })");
    expect(s).not.toMatch(/transitionJob\(jobId, \["processing"\], "finalizing"\)/);
  });

  it("stores the result, completes the row, settles, THEN notifies", () => {
    const upload = s.indexOf("uploadFinalResult({");
    const complete = s.indexOf('"completed", {');
    const settle = s.indexOf("settleCharacterReplaceCharge(ownerId, jobId)");
    const notify = s.indexOf("notifyAiJobFinished({");
    expect(upload).toBeGreaterThan(0);
    expect(complete).toBeGreaterThan(upload);
    expect(settle).toBeGreaterThan(complete);
    expect(notify).toBeGreaterThan(settle);
  });

  it("a transient failure schedules a retry and keeps the provider URL; only a permanent one or the last attempt refunds", () => {
    expect(s).toContain("isTransientFinalizeFailure(failure.code, failure.detail)");
    expect(s).toContain("if (transient && attempt < maxAttempts) {");
    expect(s).toContain("scheduleFinalizationRetry(jobId, { nextAt");
    // The retry branch returns before failFinalize is reached.
    const retry = s.indexOf("scheduleFinalizationRetry(jobId, { nextAt");
    const giveUp = s.indexOf("await failFinalize(job, failure, { exhausted: transient })");
    expect(retry).toBeGreaterThan(0);
    expect(giveUp).toBeGreaterThan(retry);
    // `retry: true` — the frontend reads a scheduled retry as a hand-off, never as a decline (Part 8, production 2026-09-14).
    expect(s.slice(retry, giveUp)).toContain("return { ok: false, jobId, retry: true, code: failure.code, detail: `retry scheduled:");
    // The retry branch never touches the money or the member.
    expect(s.slice(retry, giveUp)).not.toContain("releaseJobFunding");
    expect(s.slice(retry, giveUp)).not.toContain("notifyAiJobFailed");
  });

  it("the refund is the idempotent product-wallet path and is recorded in the audit log", () => {
    const fail = s.slice(s.indexOf("async function failFinalize"));
    /*
      The feature is the ROW's. 2026-10-04: this used to read
      `updated.feature === "ai_lip_sync" ? "ai_lip_sync" : "ai_character_replace"`,
      which labelled every other tool a Character Replace — and
      `releaseJobFunding` branches on the feature to pick the undo.
    */
    expect(fail).toContain("const refundFeature = isWalletFundedFeature(updated.feature) ? updated.feature : \"ai_character_replace\";");
    expect(fail).toContain("releaseJobFunding({ job: updated, subject, feature: refundFeature");
    // teeth: the push must name the same tool the refund did, never a hardcoded one
    expect(fail).toContain("notifyAiJobFailed({ userId: subject.userId, jobId: job.id, feature: refundFeature");
    expect(fail).toContain('recordJobEvent(job.id, "refund.issued"');
    expect(fail.indexOf('"refund.issued"')).toBeGreaterThan(fail.indexOf("releaseJobFunding("));
  });
});

/* ───────────────────────── the claim itself ─────────────────────────────── */

describe("claimFinalization — one owner, counted attempts, in one UPDATE", () => {
  const s = src("lib/ai/job-store.ts");
  const claim = s.slice(s.indexOf("export async function claimFinalization"), s.indexOf("export async function scheduleFinalizationRetry"));

  it("is a compare-and-set on status, attempts and the lease", () => {
    expect(claim).toContain('.in("status", ["processing", "finalizing"])');
    expect(claim).toContain('.eq("finalize_attempts", row.finalize_attempts)');
    expect(claim).toContain("finalize_lease_until.is.null,finalize_lease_until.lte.");
    expect(claim).toContain("finalize_attempts: row.finalize_attempts + 1");
  });

  it("refuses before writing when exhausted, leased, or not yet due", () => {
    expect(claim).toContain('return { claimed: null, reason: "exhausted" }');
    expect(claim).toContain('return { claimed: null, reason: "leased" }');
    expect(claim).toContain('return { claimed: null, reason: "not-due" }');
  });

  it("the new columns are selected — a column that is not named is undefined, not null", () => {
    expect(s).toContain("finalize_attempts, finalize_lease_until, finalize_next_at, finalize_error, metadata");
  });
});

/* ───────────────────────── recovery + the cron (§12–§13, §33) ───────────── */

describe("the recovery sweep — the same functions the live paths use, and nothing for AI Clean", () => {
  const s = src("lib/ai/recovery.ts");
  it("re-dispatches through the one worker route, reconciles through the one reconciler, stalls through the one sweep", () => {
    expect(s).toContain("dispatchFinalization(row.id)");
    expect(s).toContain("reconcileWithProvider(row, now)");
    expect(s).toContain("failStalledJob(row, now)");
    expect(s).toContain("notifyAiJobFromRow(row.id, { local: true })");
  });
  it("only the wallet-funded tools' rows enter the lease/retry branches (Character Replace, and Lip Sync Pro since 2026-09-21)", () => {
    expect(s).toContain("const retryable = isWalletFundedFeature(row.feature);");
    expect(s).toContain('if (row.status === "finalizing" && retryable) {');
    expect(s).toContain('if (row.status === "processing" && providerUrl && retryable) {');
  });
  it("a job still under lease is left alone", () => {
    expect(s).toContain('if (leased) return "working";');
  });
  it("giving up ends the job from finalizing, refunds once through the product wallet, and tells the member once", () => {
    const give = s.slice(s.indexOf("export async function giveUpFinalization"));
    expect(give).toContain('transitionJob(row.id, ["finalizing"], "failed"');
    expect(give).toContain('feature: isWalletFundedFeature(updated.feature) ? updated.feature : "ai_character_replace"');
    expect(give).toContain("notifyAiJobFailed({");
  });

  it("the cron route is authorised like every other cron and runs every 10 minutes on Vercel Cron", () => {
    const route = src("app/api/cron/ai-reconcile/route.ts");
    expect(route).toContain("cronAuthorized(request)");
    expect(route).toContain("sweepAiJobs()");
    expect(src("vercel.json")).toContain('"path": "/api/cron/ai-reconcile"');
    expect(src("vercel.json")).toMatch(/"schedule": "\*\/10 \* \* \* \*"/);
    const wf = src(".github/workflows/cron-ai-reconcile.yml");
    expect(wf).toContain("/api/cron/ai-reconcile");
    expect(wf).toContain("secrets.CRON_SECRET");
  });

  it("the member's poll AND the history list run the same step, throttled, for Character Replace only", () => {
    const poll = src("app/api/ai/jobs/[id]/route.ts");
    expect(poll).toContain("isWalletFundedFeature(row.feature) && recoveryDue(row.id) ? await recoverJob(row)");
    expect(s).toContain("RECOVERY_EVERY_MS = 30_000");
    // Owner, 2026-09-14: a job left mid-run and revisited through HISTORY sat at "processing" — the list only read.
    const list = src("app/api/ai/jobs/route.ts");
    expect(list).toContain("!isWalletFundedFeature(row.feature) || !isActiveStatus(row.status) || !recoveryDue(row.id)");
    expect(list).toContain("await recoverJob(row)");
    expect(list).toContain("getOwnJob(subject, row.id)");
  });
});

/* ───────────────────────── the webhook (§9) ─────────────────────────────── */

describe("the webhook — verified, located by a unique id, idempotent, audited", () => {
  // 2026-09-21: the route verifies Replicate's signature; the sequence after it is lib/ai/webhook-handler.ts, shared with /api/webhooks/fal.
  const s = src("app/api/ai/replicate/webhook/route.ts");
  const h = src("lib/ai/webhook-handler.ts");
  it("verifies the raw bytes before anything, and answers 200 to a refusal", () => {
    expect(s.indexOf("await request.text()")).toBeLessThan(s.indexOf("verifyReplicateWebhook({"));
    expect(s.indexOf("verifyReplicateWebhook({")).toBeLessThan(s.indexOf("handleProviderCallback("));
    expect(h.indexOf("findJobByPredictionId(")).toBeGreaterThan(0);
  });
  it("records received vs ignored (duplicate / out of order) before any transition", () => {
    const audit = h.indexOf('stale ? "webhook.ignored" : "webhook.received"');
    expect(audit).toBeGreaterThan(0);
    expect(audit).toBeLessThan(h.indexOf('transitionJob(job.id, ["queued"], "processing"'));
  });
  it("every state change is a compare-and-set from the statuses it may leave", () => {
    expect(h).toContain('transitionJob(jobId, ["queued", "processing"], "failed"');
    expect(h).toContain('transitionJob(job.id, ["queued", "processing"], "cancelled"');
    expect(h).not.toMatch(/\.update\(\{ status:/);
    expect(s).not.toMatch(/\.update\(\{ status:/);
  });
});

/* ───────────────────────── notifications (§14–§23) ──────────────────────── */

describe("notifications — the exact copy, one system, once per job, never load-bearing", () => {
  it("§16 completed and failed copy, with the refund said only when the ledger says so", () => {
    const done = aiNotificationCopy({ feature: "ai_character_replace", outcome: "completed" });
    expect(done.title).toBe("Your video is ready ✨");
    expect(done.body).toBe("Your Character Replace video has finished processing. Tap to view it.");
    const refunded = aiNotificationCopy({ feature: "ai_character_replace", outcome: "failed", refunded: true });
    expect(refunded.title).toBe("Character Replace couldn't finish");
    expect(refunded.body).toBe("Something went wrong while processing your video. Your balance has been refunded.");
    const pending = aiNotificationCopy({ feature: "ai_character_replace", outcome: "failed", refunded: false });
    expect(pending.body).not.toContain("has been refunded");
    expect(pending.body).toContain("being processed");
    const free = aiNotificationCopy({ feature: "ai_character_replace", outcome: "failed", refunded: null });
    expect(free.body).not.toContain("refunded");
  });

  it("uses the existing push system only — sendSmartPush, the downloads category, the claim, no second sender", () => {
    const s = src("lib/ai/notify.ts");
    expect(s).toContain("sendSmartPush(");
    expect(s).not.toContain("webpush.sendNotification");
    expect(s).not.toContain("sendPushToUser(");
    expect(s).toContain('"downloads"');
    // The claim (notified_at) is the dedupe record; it is taken before the send.
    const finished = s.slice(s.indexOf("export async function notifyAiJobFinished"), s.indexOf("export async function notifyAiJobFailed"));
    expect(finished.indexOf("claimAiNotification(opts.jobId)")).toBeLessThan(finished.indexOf("sendSmartPush("));
    // A process without keys hands off instead of claiming.
    expect(finished.indexOf("handOffIfNoKeys(opts.jobId, opts.local)")).toBeLessThan(finished.indexOf("claimAiNotification(opts.jobId)"));
    // A push that throws is caught — it never fails the job or the refund.
    expect(finished).toContain("catch (e)");
  });

  it("the deep link names the job; the page re-authorises it server-side", () => {
    const s = src("lib/ai/notify.ts");
    // Part 7: the result route, by job id; the page checks ownership on the server before it renders.
    expect(s).toContain("/studio/ai/character-replace/result/${encodeURIComponent(jobId)}");
    const result = src("app/api/ai/jobs/[id]/result/route.ts");
    expect(result).toContain("getOwnJob(");
  });

  it("the hand-off route accepts one uuid and reads the outcome from the row", () => {
    const s = src("app/api/internal/ai/notify/route.ts");
    expect(s).toContain("z.object({ jobId: z.string().uuid() }).strict()");
    expect(s).toContain("notifyAiJobFromRow(parsed.data.jobId, { local: true })");
    expect(s).toContain('request.headers.get("x-worker-secret") !== WORKER_SECRET');
  });
});

/* ───────────────────────── attempts (§7) ────────────────────────────────── */

describe("a retry is a new attempt of the same project — never a rewrite", () => {
  const base = {
    clientRequestId: "req_0123456789abcdef",
    photo: { name: "me.jpg", mimeType: "image/jpeg", size: 1000, width: 800, height: 800 },
    video: { name: "clip.mp4", mimeType: "video/mp4", size: 5000, durationMs: 3000, width: 720, height: 1280, hasAudio: true },
  };
  it("the create request may carry the finished attempt it retries, and nothing else new", () => {
    expect(createCharacterReplaceJobSchema.safeParse(base).success).toBe(true);
    expect(createCharacterReplaceJobSchema.safeParse({ ...base, retryOf: "2f7f4a3e-0c3a-4b1e-9d4b-6d5a1c0e9a11" }).success).toBe(true);
    expect(createCharacterReplaceJobSchema.safeParse({ ...base, retryOf: "not-a-uuid" }).success).toBe(false);
    expect(createCharacterReplaceJobSchema.safeParse({ ...base, attempt: 2 }).success).toBe(false);
  });
  it("the route verifies the link is the member's own finished job and numbers the new row", () => {
    // 0166: the lineage is resolved and written in lib/ai/character-replace/open-job.ts, shared by the single, batch and retry routes
    const s = src("lib/ai/character-replace/open-job.ts");
    expect(s).toContain("getOwnJob(subject, retryOf)");
    expect(s).toContain('if (isActiveStatus(prior.status)) return refuse("JOB_ALREADY_PROCESSING")');
    expect(s).toContain("attempt: input.lineage?.attempt ?? 1");
    expect(s).toContain("retry_of: input.lineage?.retryOf ?? null");
    expect(src("app/api/ai/character-replace/jobs/route.ts")).toContain("resolveLineage(subject, feature, retryOf)");
  });
  it("the workspace keeps the draft on Try again and links the next start", () => {
    const hook = src("features/ai/character-replace/use-character-replace-workspace.ts");
    expect(hook).toContain("retryOf.current = failedJobId;");
    expect(hook).toContain("...(retryOf.current ? { retryOf: retryOf.current } : {})");
    const shell = src("features/ai/character-replace/character-replace-workspace.tsx");
    expect(shell).toContain("onRetry={retryJob}");
  });
});

/* ───────────────────────── admin (§35–§36) ──────────────────────────────── */

describe("admin recovery — confirmed, reasoned, logged, and only through the live paths", () => {
  const s = src("app/api/admin/ai/character-replace/jobs/[id]/recover/route.ts");
  it("gates on the admin user and records the action before acting", () => {
    expect(s).toContain("await getAdminUser()");
    for (const a of ["retry_finalization", "reconcile", "retry_notification", "refund"]) {
      expect(s).toContain(`"admin.${a}"`);
    }
    const retry = s.slice(s.indexOf('case "retry_finalization"'), s.indexOf('case "reconcile"'));
    expect(retry.indexOf('"admin.retry_finalization"')).toBeLessThan(retry.indexOf("dispatchFinalization(id)"));
    const refund = s.slice(s.indexOf('case "refund"'));
    expect(refund.indexOf('"admin.refund"')).toBeLessThan(refund.indexOf("refundCharacterReplaceCharge("));
  });
  it("refunds only a job that has already failed, and never completes a job by hand", () => {
    expect(s).toContain('job.status === "failed" || job.status === "cancelled" || job.status === "expired"');
    expect(s).not.toContain('"completed"');
  });
  it("the table asks for a reason and a confirmation before posting", () => {
    const ui = src("features/admin/character-replace-job-actions.tsx");
    expect(ui).toContain("window.prompt(");
    expect(ui).toContain("window.confirm(");
    expect(ui).not.toContain("setInterval");
  });
});

describe("summarizeCharacterReplaceJobs", () => {
  const job = (over: Partial<CharacterReplaceAdminJob>): CharacterReplaceAdminJob => ({
    id: "j",
    createdAt: new Date().toISOString(),
    startedAt: null,
    completedAt: new Date().toISOString(),
    status: "completed",
    userId: "u",
    quality: "480p",
    durationMs: 3000,
    trimmed: false,
    chargedCents: 30000,
    currency: "NGN",
    refunded: false,
    predictionId: null,
    modelVersion: null,
    errorCode: null,
    failureCategory: null,
    attempt: 1,
    finalizeAttempts: 0,
    finalizeNextAt: null,
    finalizeError: null,
    finalizeMs: null,
    notifiedAt: null,
    notifyPending: false,
    stuck: false,
    mode: "full_character",
    model: null,
    provider: "replicate",
    test: false,
    stage: null,
    voiceSource: null,
    lipSyncMode: null,
    providerCostUsdCents: null,
    rateCents: null,
    batchId: null,
    batchIndex: null,
    batchSize: null,
    audience: null,
    waitedMs: null,
    fileName: null,
    billing: null,
    ...over,
  });
  it("counts what the operator asked for", () => {
    const sum = summarizeCharacterReplaceJobs([
      job({}),
      job({ status: "failed", refunded: true }),
      job({ status: "processing", completedAt: null }),
      job({ status: "finalizing", completedAt: null, finalizeAttempts: 1, finalizeNextAt: new Date().toISOString() }),
      job({ status: "processing", completedAt: null, stuck: true }),
    ]);
    expect(sum).toMatchObject({ active: 3, processing: 2, finalizing: 1, retrying: 1, stuck: 1, completed24h: 1, failed24h: 1, refunded24h: 1 });
  });
});

/* ───────────────────────── the migration (0156) ─────────────────────────── */

describe("migration 0156 — plain DDL, the audit table locked to the service role", () => {
  const sql = src("supabase/migrations/0156_ai_background_reliability.sql");
  it("has no dollar-quoted block (the partial-apply trap)", () => {
    expect(sql).not.toMatch(/\$\$/);
  });
  it("adds the four columns with separate statements and the recovery index", () => {
    for (const c of ["finalize_attempts", "finalize_lease_until", "finalize_next_at", "finalize_error"]) {
      expect(sql).toContain(`add column if not exists ${c}`);
    }
    expect(sql).toContain("ai_jobs_recovery_idx");
  });
  it("the audit table has RLS on, no member policy, and every grant revoked from the browser roles", () => {
    expect(sql).toContain("alter table public.ai_job_events enable row level security;");
    expect(sql).toContain("revoke all on table public.ai_job_events from anon, authenticated;");
    expect(sql).not.toMatch(/create policy .* on public\.ai_job_events/);
  });
});

/* ───────────────────────── Video Ready (owner, 2026-09-14) ──────────────── */

describe("Video Ready — the master is the model's output, shown and saved without a transform", () => {
  /*
    ── 🔴 PURELY NATURAL (owner, 2026-09-14) ──────────────────────────────
    "The result and filter should be purely natural from replicate." The
    finalizer stores the file it downloaded: no ffmpeg pass of any kind on
    the master, and the prepare service runs one plan with no tone-map.
  */
  it("the finalizer stores the provider's picture byte for byte — no colour tags, no re-encode; the one pass is the voice swap with the video stream COPIED", () => {
    const s = src("server/services/ai-character-replace-finalize-service.ts");
    expect(s).toContain("let finalFile = outputFile;");
    expect(s).not.toMatch(/buildColorTagArgs|buildContainerTagArgs|runFfmpegQuiet|h264_metadata|isColorTagged/);
    expect(s).not.toMatch(/eq=saturation|saturationMatch|buildColorMatchArgs|-crf/);
    // Part 6: a new voice without lip sync is an audio swap — the picture is a stream copy (lib/ai/ffmpeg-plan.ts buildRestoreArgs with canCopyVideo).
    expect(s).toContain("if (newVoice && !lipSynced && wavPath && meta && ownerId) {");
    expect(s).toContain("canCopyVideo: true");
    expect(s.split("restoreOriginalAudio(").length).toBe(2); // one call site, inside that branch
  });
  it("the prepare service tone-maps nothing and tags nothing", () => {
    const s = src("server/services/ai-character-replace-prepare-service.ts");
    expect(s).not.toMatch(/isHdrSource|toneMapped|hdr:/);
    // 2026-09-21: the plan gained a provider PROFILE (the Kling geometry) — still only the trim, the size and, for Kling, the rate
    expect(s).toContain("const plan: PreparePlan = { input: videoFile, output: preparedFile, startMs: range.startMs, endMs: trimmed ? range.endMs : null, profile,");
    expect(s).not.toMatch(/zscale|tonemap|colorspace=|-color_primaries/);
  });
  it("the download route redirects to the stored bytes — no video passes through a function", () => {
    const s = src("app/api/ai/jobs/[id]/result/route.ts");
    expect(s).toContain("NextResponse.redirect(signed.url");
    expect(s).not.toMatch(/ffmpeg|transcode/i);
  });
  it("the viewer applies no CSS filter and fetches nothing into memory by itself", () => {
    const p = src("features/ai/character-replace/video-ready-player.tsx");
    expect(p).not.toMatch(/filter:|saturate\(|contrast\(|brightness\(/);
    expect(p).not.toContain("fetch(");
    expect(p).toContain('preload="metadata"');
    expect(p).toContain("webkitEnterFullscreen");
    expect(p).toContain("requestFullscreen(");
    expect(p).toContain("env(safe-area-inset-bottom)");
  });
  it("Share is drawn only where a file can be shared, and never invents an 'open in Photos' button", () => {
    const r = src("features/ai/character-replace/result.tsx");
    expect(r).toContain("navigator.canShare?.({ files: [file] })");
    expect(r).toContain("typeof navigator.share === \"function\" && typeof navigator.canShare === \"function\"");
    expect(r).not.toMatch(/Open in (Google )?Photos/);
    // Download stays the platform's one implementation.
    expect(r).toContain("startAiResultDownload(result.job)");
    expect(r).not.toContain("<a download");
  });
});
