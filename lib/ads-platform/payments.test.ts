import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { AI_WALLET_DEFAULTS, normalizePaymentRouting, type TopupProviderId } from "@/lib/ai/credits/wallet-config";
import { routePayment } from "@/lib/payments/router";
import { PaystackHttpError, PaystackNotConfiguredError, paystackFailureIsDefinite, paystackRefusedForSure } from "@/lib/paystack/paystack";

import { firstCheckout, paymentState, type PaymentStart } from "./payment-server";

/** These tests are about the route table: the member is in a Paystack country (the country rule has its own tests in lib/payments/paystack-countries.test.ts). */
const PAYSTACK_HERE = { country: "NG", paystackCountries: ["NG"] };

/**
 * Part 3 — ads paid through the EXISTING Paystack rail (Bachs was removed on 2026-10-17).
 *
 * The money state machine (begin, release, settle, reverse, reconciliation)
 * was EXECUTED against a real Postgres when 0197 was written: 41 checks
 * covering the brief's matrix (T1–T24), 118 with Parts 1–2, and mutants of
 * the amount check, the quote check and the checkout window each failed
 * them. Pinned here: the router, the fallback rule, error classification,
 * the webhook ordering and the contract of the SQL.
 */

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const M197 = src("supabase/migrations/0197_ad_platform_payments.sql");

describe("routing — the existing router, a new purpose", () => {
  const routing = normalizePaymentRouting(null);
  const both = () => true;

  it("default (owner 2026-10-27): Paystack first in Nigeria with Flutterwave the switch; Flutterwave first elsewhere", () => {
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "NG", routing, usable: both })).toEqual(["paystack", "flutterwave"]);
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "other", routing, usable: both })).toEqual(["flutterwave", "paystack"]);
  });
  it("while Flutterwave's account capability is unconfirmed (not usable), the route is Paystack alone — as before", () => {
    const paystackOnly = (p: string) => p === "paystack";
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "NG", routing, usable: paystackOnly })).toEqual(["paystack"]);
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "other", routing, usable: paystackOnly })).toEqual(["paystack"]);
  });
  it("a SAVED route that still names Bachs reads as the whole default route (Paystack always the fallback) — never an error, never Bachs", () => {
    const saved = normalizePaymentRouting({ NG: { ad_campaign: { primary: "bachs", fallback: "paystack" }, wallet_topup: { primary: "bachs", fallback: null } } });
    expect(saved.NG.ad_campaign).toEqual({ primary: "paystack", fallback: "flutterwave" });
    // 🔴 never a single-rail route that could close payments: the whole default, both rails
    expect(saved.NG.wallet_topup).toEqual({ primary: "paystack", fallback: "flutterwave" });
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "wallet_topup", market: "NG", routing: saved, usable: (p) => p === "paystack" })).toEqual(["paystack"]);
    expect(JSON.stringify(normalizePaymentRouting(saved))).not.toContain("bachs");
  });
  it("a saved config from before 0197 gains the ads row with the defaults", () => {
    const old = { NG: { wallet_topup: { primary: "paystack", fallback: null } }, other: {} };
    expect(normalizePaymentRouting(old).NG.ad_campaign).toEqual(AI_WALLET_DEFAULTS.routing.NG.ad_campaign);
  });
  it("T20 a provider the route does not allow (a removed one included), or an unconfigured one, is ignored", () => {
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "NG", routing, usable: both, preferred: "bachs" })).toEqual(["paystack", "flutterwave"]);
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "NG", routing, usable: both, preferred: "stripe" })).toEqual(["paystack", "flutterwave"]);
    // a member's preference only REORDERS what the route allows
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "NG", routing, usable: both, preferred: "flutterwave" })).toEqual(["flutterwave", "paystack"]);
    expect(routePayment({ ...PAYSTACK_HERE,  purpose: "ad_campaign", market: "NG", routing, usable: () => false })).toEqual([]);
  });
});

describe("the fallback rule — only after a REFUSAL (generic: shown with two stand-in providers)", () => {
  const run = async (answers: Record<string, PaymentStart>) => {
    const tried: string[] = [];
    const r = await firstCheckout(["first", "second"] as unknown as TopupProviderId[], async (p) => {
      tried.push(p);
      return answers[p]!;
    });
    return { r, tried };
  };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  it("T1 the first creates the checkout → the second is never touched", async () => {
    const { r, tried } = await run({ first: { kind: "redirect", url: "https://checkout.example/x", reference: "a", provider: "paystack" } });
    expect(r.kind).toBe("redirect");
    expect(tried).toEqual(["first"]);
  });
  it("T2 the first refused BEFORE a session existed → the second", async () => {
    const { r, tried } = await run({
      first: { kind: "refused", code: "provider_refused", status: 503 },
      second: { kind: "redirect", url: "https://checkout.paystack.com/y", reference: "b", provider: "paystack" },
    });
    expect(tried).toEqual(["first", "second"]);
    expect(r).toMatchObject({ kind: "redirect", provider: "paystack" });
  });
  it("T3 an UNKNOWN outcome → verifying, and the next is NOT tried", async () => {
    const { r, tried } = await run({ first: { kind: "verifying", reference: "frenz_ad_1" }, second: { kind: "redirect", url: "x", reference: "z", provider: "paystack" } });
    expect(tried).toEqual(["first"]);
    expect(r).toEqual({ kind: "verifying", reference: "frenz_ad_1" });
  });
  it("a business refusal (expired quote) never tries another rail", async () => {
    const { tried } = await run({ first: { kind: "refused", code: "quote_expired", status: 409 } });
    expect(tried).toEqual(["first"]);
  });
  it("everything refused → payment_not_started (nobody was charged)", async () => {
    const { r } = await run({ first: { kind: "refused", code: "provider_refused", status: 503 }, second: { kind: "refused", code: "provider_refused", status: 503 } });
    expect(r).toEqual({ kind: "refused", code: "payment_not_started", status: 503 });
    warn.mockClear();
  });
});

describe("what counts as a refusal (Paystack's own message)", () => {
  const err = (m: string, name = "Error") => Object.assign(new Error(m), { name });
  it("Paystack: its own 4xx answer is a refusal; a timeout, a network drop or a non-JSON 5xx page is UNKNOWN", () => {
    // every Paystack answer arrives as a PaystackHttpError carrying its HTTP status (paystack() in lib/paystack/paystack.ts)
    expect(paystackFailureIsDefinite(new PaystackHttpError("Duplicate Transaction Reference", 400))).toBe(true);
    expect(paystackFailureIsDefinite(err("aborted", "TimeoutError"))).toBe(false);
    expect(paystackFailureIsDefinite(err("aborted", "AbortError"))).toBe(false);
    expect(paystackFailureIsDefinite(err("fetch failed", "TypeError"))).toBe(false);
    expect(paystackFailureIsDefinite(err("Unexpected token <", "SyntaxError"))).toBe(false);
  });
  it("Part 4.2: a JSON 5xx from Paystack is UNKNOWN (it may have created the transaction); no key is definite (nothing was sent)", () => {
    expect(paystackFailureIsDefinite(new PaystackHttpError("An error occurred", 500))).toBe(false);
    expect(paystackFailureIsDefinite(new PaystackHttpError("Service unavailable", 503))).toBe(false);
    // a 2xx with status:false is not a documented refusal
    expect(paystackFailureIsDefinite(new PaystackHttpError("no", 200))).toBe(false);
    // an error that is not Paystack's answer proves nothing
    expect(paystackFailureIsDefinite(err("something else"))).toBe(false);
    expect(paystackFailureIsDefinite("not an error")).toBe(false);
    expect(paystackFailureIsDefinite(new PaystackNotConfiguredError())).toBe(true);
    expect(new PaystackNotConfiguredError().message).toBe("Paystack is not configured");
  });
  it("Part 4.2: the stricter rule (Character Replace, plans, payouts, verify calls) is unchanged: only a 4xx", () => {
    expect(paystackRefusedForSure(new PaystackHttpError("Invalid key", 401))).toBe(true);
    expect(paystackRefusedForSure(new PaystackHttpError("upstream", 502))).toBe(false);
    expect(paystackRefusedForSure(new PaystackNotConfiguredError())).toBe(false);
    expect(paystackRefusedForSure(err("aborted", "TimeoutError"))).toBe(false);
  });
});

describe("the 2026-10 Bachs integration's rows are held, never touched (Bachs is back only as the 2026-12-11 Africa rail)", () => {
  const pay = src("lib/ads-platform/payment-server.ts");
  it("a removed provider's open checkout is never handed back (that would send the advertiser to Bachs)", () => {
    expect(pay).toMatch(/if \(legacyProvider\(open\)\) return \{ kind: "verifying", reference: open\.reference \};\s*if \(open\.status === "pending" && open\.checkout_url\)/);
    expect(pay).toContain("if (open?.checkout_url && !legacyProvider(open)) return");
  });
  it("never re-asked, released or settled by code: resolve, askProvider and the reconcile sweep all stop at it", () => {
    expect(pay).toMatch(/export async function resolveUncertainAttempt\(db: Db, a: Attempt\): Promise<PaymentStart> \{\s*if \(legacyProvider\(a\)\) return \{ kind: "verifying", reference: a\.reference \};/);
    expect(pay).toMatch(/async function askProvider\(db: Db, a: Attempt\): Promise<void> \{\s*\/\/[^\n]*\n\s*if \(legacyProvider\(a\)\) return;/);
    // the sweep asks only the rails that can hold a payment — Paystack and Flutterwave (attempts still open from before
    // 2026-12-11), Korapay (open attempts), Bachs (the Africa rail since 2026-12-11) and the wallet
    expect(pay).toMatch(/\.eq\("purpose", "ad_campaign"\)\s*\.in\("provider", \["paystack", "flutterwave", "korapay", "bachs", "wallet"\]\)\s*\.in\("status", \["pending", "verification_required"\]\)/);
    // a "bachs" row is live only with today's `_bx_` reference; one of the 2026-10 integration (frenz_bachs_…) stays held
    expect(pay).toContain('(a.provider === "bachs" ? !isBachsReference(a.reference) :');
  });
  it("none of the 2026-10 Bachs code is left to call (today's rail is lib/bachs)", () => {
    expect(pay).not.toMatch(/postBachsCheckout|getBachsCheckout|handleBachsAd|@\/lib\/payments\/bachs/);
  });
});

describe("the advertiser sees the server's truth", () => {
  it("never 'live' unless every campaign is active; a redirect alone is 'verifying'", () => {
    expect(paymentState("pending", ["payment_processing"])).toBe("verifying");
    expect(paymentState("success", ["paid"])).toBe("activating");
    expect(paymentState("success", ["active", "paid"])).toBe("activating");
    expect(paymentState("success", ["active", "active"])).toBe("live");
    expect(paymentState("success", ["validating"])).toBe("review");
    expect(paymentState("mismatch", ["payment_processing"])).toBe("review");
    expect(paymentState("verification_required", [])).toBe("verifying");
    expect(paymentState("failed", [])).toBe("failed");
    expect(paymentState("abandoned", [])).toBe("cancelled");
    expect(paymentState("chargeback", ["paused"])).toBe("chargeback");
  });
  it("2026-10-09: the first check starts at once — never behind the browser's sign-in state — and a deploy cannot reload it away", () => {
    const page = src("features/ads-platform/payment-return.tsx");
    expect(page).not.toContain("useUser(");
    expect(page).toContain("if (!reference) return;\n    // a deploy landing meanwhile");
    expect(page).toContain("const release = beginCriticalActivity();");
    expect(page).toContain("if (res.status === 401) {");
  });
  it("the return page checks a handful of times on a widening backoff, then stops", () => {
    const page = src("features/ads-platform/payment-return.tsx");
    expect(page).toContain("const BACKOFF_MS = [0, 2_000, 4_000, 8_000, 15_000, 30_000];");
    expect(page).not.toMatch(/setInterval\(/);
    // "Payment verified" / "Campaign Live" only once the SERVER says so (§80.13–14)
    expect(page).toMatch(/case "paid":\s*case "activating":\s*return \{ title: "Payment verified"/);
    expect(page).toMatch(/case "live":\s*return \{ title: "Campaign Live"/);
    expect(page).toMatch(/const state = view\?\.state \?\? "verifying";/);
    // §69: leaving the page cancels the timer AND the request in flight
    expect(page).toContain("if (timer.current) clearTimeout(timer.current);");
    expect(page).toContain("inflight.current?.abort();");
    // a manual check can never stack on one already running
    expect(page).toContain("if (!reference || inflight.current) return null;");
    expect(page).toMatch(/disabled=\{checking\}/);
  });
  it("§58 an uncertain payment says 'do not pay again' rather than offering a fresh payment first", () => {
    const page = src("features/ads-platform/payment-return.tsx");
    expect(page).toContain('if (paymentStatus === "verification_required")');
    expect(page).toContain('"Payment could not be verified"');
    expect(page).toContain("You don't need to pay again yet.");
    // "Paid" is the server's word only: an unconfirmed payment is an "Amount"
    expect(page).toContain('const paid = view?.paymentStatus === "success";');
    expect(page).toContain('totalLabel={paid ? "Paid" : "Amount"}');
    expect(page).toContain('"Payment failed", body: "Your campaign was not activated. No campaign credit was applied."');
    expect(page).toContain('"Your payment session expired", body: "The campaign price or promotion may have changed."');
  });
  it("§59 an expired quote stops and asks for a review; a changed price is shown before it is paid", () => {
    const wiz = src("features/ads-platform/advertise-wizard.tsx");
    // the held price ran out: no silent re-quote
    expect(wiz).toMatch(/if \(quote && Date\.parse\(quote\.expiresAt\) <= Date\.now\(\) \+ 30_000\) \{\s*setLocked\(null\);\s*setSessionExpired\(true\);\s*return;/);
    // the server's price differs from the estimate on screen: show it, do not pay it on this tap
    // 0325: the free trial credit is the one known difference, and it is the server's figure
    expect(wiz).toMatch(/if \(quote\.total \+ \(quote\.trialCreditMinor \?\? 0\) !== est\.total \|\| quote\.currency !== est\.currency\) \{\s*setPriceUpdated\(true\);\s*return;/);
    // the server refusing a stale quote lands on the same screen
    expect(wiz).toMatch(/r\.code === "quote_expired" \|\| r\.code === "quote_invalid" \|\| r\.code === "not_payable"\) \{\s*setLocked\(null\);\s*setSessionExpired\(true\);/);
    expect(wiz).toContain("Your payment session expired");
    expect(wiz).toContain("loadAdCatalog(Date.now(), { fresh: true })");
  });
  it("T19/T21 the browser sends a campaign and a quote - never an amount, currency, duration or status", () => {
    const wiz = src("features/ads-platform/advertise-wizard.tsx");
    // every pay call sends the campaign, the quote and (from the region page) the region — nothing priced by the page
    const bodies = [...wiz.matchAll(/api<[^>]*>\("\/api\/ads\/payment\/create", "POST", (\{[^}]*\})\)/g)].map((m) => m[1]);
    expect(bodies).toHaveLength(3);
    for (const b of bodies) expect(b).toMatch(/^\{ campaignId(: form\.campaignId)?, quoteId(: quote\.quoteId)?(, region: "(africa|world)")? \}$/);
    const route = src("app/api/ads/payment/create/route.ts");
    expect(route).not.toMatch(/body\.(amount|price|total|currency|duration|status|promotion|days)/);
    expect(route).toContain("parsePaymentRegion(body.region)");
  });
  it("T18 the pay button is disabled from the first tap until the page leaves", () => {
    const wiz = src("features/ads-platform/advertise-wizard.tsx");
    expect(wiz).toContain("if (!form.campaignId || !rulesAccepted || busy || !est) return;");
    expect(wiz).toContain("return; // stays busy: the page is leaving");
    expect(wiz).toMatch(/onClick=\{\(\) => void pay\(\)\}\s*disabled=\{!rulesAccepted \|\| !!busy \|\| !est \|\| sessionExpired\}/);
    // §55: while it is disabled, the label says what is happening
    expect(wiz).toContain('"Preparing Payment…"');
    expect(wiz).toContain('"Opening Secure Checkout…"');
  });
});

describe("webhooks: the existing endpoints, an ad branch BEFORE every wallet line", () => {
  it("the Bachs webhook (2026-12-11) handles only today's `_bx_` references — a 2026-10 delivery settles nothing", () => {
    const w = src("app/api/bachs/webhook/route.ts");
    expect(w).toContain("const purpose = bachsReferencePurpose(ref);");
    expect(w).toContain('if (!purpose) return ACK({ ignored: "not a Frenz reference" });');
    expect(w).toContain("case \"ad_campaign\":");
  });
  it("Paystack: the ad branch comes after the signature and before the top-up and plan branches", () => {
    const w = src("app/api/paystack/webhook/route.ts");
    const sig = w.indexOf("verifyPaystackSignature(payload, sig)");
    const ad = w.indexOf("event.data?.metadata?.purpose === AD_CAMPAIGN_PURPOSE");
    expect(sig).toBeGreaterThan(-1);
    expect(ad).toBeGreaterThan(sig);
    expect(ad).toBeLessThan(w.indexOf("event.data?.metadata?.purpose === CHARACTER_REPLACE_TOPUP_PURPOSE"));
    expect(ad).toBeLessThan(w.indexOf("isAiPlanEvent("));
    expect(w).toContain('claimProviderEvent("paystack", key, event.event, ref)');
  });
  it("refunds and disputes are matched by our reference prefix (Paystack) - nothing else is touched", () => {
    const pay = src("lib/ads-platform/payment-server.ts");
    expect(pay).toMatch(/\[data\.transaction_reference, tx\?\.reference, data\.reference\]\.find\(\(v\): v is string => typeof v === "string" && v\.startsWith\(AD_PAYSTACK_PREFIX\)\)/);
  });
});

describe("0197 — the money state in the database", () => {
  const fn = (name: string) => {
    const s = M197.indexOf(`create or replace function public.${name}(`);
    expect(s, name).toBeGreaterThan(-1);
    return M197.slice(s, M197.indexOf("$$;", s));
  };
  it("no second payment table: ads extend ai_topup_attempts and reuse payment_provider_events", () => {
    expect(M197).not.toMatch(/create table if not exists public\.\w*payment(s|_attempts|_ledger)\b/);
    expect(M197).toContain("alter table public.ai_topup_attempts add column if not exists quote_id uuid;");
    expect(src("supabase/migrations/0195_ad_platform_foundation.sql")).toContain("check (purpose in ('wallet_topup', 'ai_subscription', 'ad_campaign'))");
  });
  it("T18/T37 one open checkout per application, one payment per provider charge", () => {
    expect(M197).toMatch(/create unique index if not exists ai_topup_attempts_ad_open_idx\s+on public\.ai_topup_attempts \(item_id\)\s+where purpose = 'ad_campaign' and status in \('pending', 'verification_required'\);/);
    expect(M197).toMatch(/create unique index if not exists ai_topup_attempts_charge_idx\s+on public\.ai_topup_attempts \(provider, charge_id\) where charge_id is not null;/);
    expect(M197).toContain("create unique index if not exists ad_payment_quotes_one_open_idx on public.ad_payment_quotes (application_id) where status = 'open';");
  });
  it("begin: the quote must be open, unexpired, in USD and equal to the campaigns' locked totals", () => {
    const b = fn("ad_payment_begin");
    expect(b).toContain("if v_q.expires_at <= now() then");
    expect(b).toContain("if v_q.currency <> 'USD' or v_q.total_minor <> p_amount_usd then");
    expect(b).toContain("if v_total <> v_q.total_minor then");
    expect(b).toContain("if not coalesce(v_settings.payments_enabled, false) then");
  });
  it("settle: locked, idempotent, amount + currency + provider + purpose + window checked, never short", () => {
    const s = fn("ad_payment_settle");
    expect(s).toContain("where reference = p_reference for update;");
    expect(s).toContain("if v_a.status = 'success' then");
    expect(s).toContain("if v_a.provider <> p_provider then");
    expect(s).toContain("if v_a.purpose <> 'ad_campaign' then");
    expect(s).toContain("p_paid_amount + 1 >= coalesce(v_a.provider_amount, v_a.amount_cents)");
    expect(s).toContain("'paid_after_checkout_window'");
  });
  it("reverse follows the admin's refund and chargeback policy; a partial refund leaves the campaign to the admin", () => {
    const r = fn("ad_payment_reverse");
    expect(r).toContain("when c.started_at is null then 'remove'");
    expect(r).toContain("when p_kind = 'chargeback' then v_s.chargeback_action");
    expect(r).toContain("else v_s.refund_after_start end;");
    expect(r).toContain("if v_partial then return jsonb_build_object('ok', true, 'status', v_status, 'campaigns', 'unchanged'); end if;");
  });
  it("Part 1's shortcuts are gone: no wallet-paid ads, one settle path", () => {
    expect(M197).toContain("drop function if exists public.settle_ad_campaign_payment(text);");
    expect(M197).toContain("drop function if exists public.pay_ad_campaign_with_credits(uuid, uuid);");
    expect(src("lib/ads-platform/server.ts")).not.toMatch(/pay_ad_campaign_with_credits|settle_ad_campaign_payment/);
  });
  it("every money function is server-only", () => {
    const grants = M197.slice(M197.lastIndexOf("foreach fn in array array["));
    for (const f of ["ad_payment_begin", "ad_payment_release", "ad_payment_settle", "ad_payment_reverse", "ad_payment_inconsistencies"]) expect(grants, f).toContain(`'public.${f}(`);
    expect(grants).not.toMatch(/to anon|to authenticated/);
  });
});

describe("2026-10-09: pending ad payments are confirmed with nobody watching", () => {
  it("both scheduled jobs run the provider check; bounded by age and count", () => {
    const pay = src("lib/ads-platform/payment-server.ts");
    expect(pay).toContain("export async function reconcilePendingAdPayments(");
    expect(pay).toContain('.in("status", ["pending", "verification_required"])');
    expect(pay).toContain(".lt(\"created_at\", new Date(now - 2 * 60_000).toISOString())");
    expect(pay).toContain(".limit(25);");
    expect(pay).toMatch(/for \(const a of attempts\) \{\s*try \{\s*await askProvider\(db, a\);/);
    expect(src("lib/ads-platform/housekeeping.ts")).toContain("out.payments = await reconcilePendingAdPayments(db, now)");
    expect(src("app/api/cron/ai-reconcile/route.ts")).toContain("reconcilePendingAdPayments(createAdminClient())");
  });
});

describe("2026-10-09: ad payments go through Paystack alone; a paid campaign goes live by itself", () => {
  it("2026-12-11: something to pay needs a region — the wallet for the rest of the world, Bachs for Africa, nothing else", () => {
    const pay = src("lib/ads-platform/payment-server.ts");
    expect(pay).toContain('if (!input.rail) return { kind: "refused", code: "REGION_REQUIRED", status: 400 };');
    expect(pay).toContain("return beginWallet(db, input, applicationId, input.quoteId, totalUsd);");
    expect(pay).toContain("return beginBachs(db, { ...input, africaCountry: input.africaCountry }, applicationId, input.quoteId, totalUsd);");
    // no new Paystack or Flutterwave checkout can start
    expect(pay).not.toMatch(/beginPaystack\(|beginFlutterwave\(/);
  });
  it("0210: only HARD reasons hold activation — a pending link or a safety review does not", () => {
    const m = src("supabase/migrations/0210_ad_auto_activation.sql");
    expect(m).toContain("url_validation_status = 'blocked'");
    expect(m).not.toContain("v_flags := v_flags || 'safety_review'");
    expect(m).toContain("'validation_pending'");
  });
});
