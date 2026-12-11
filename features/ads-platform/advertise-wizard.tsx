"use client";

import { ArrowLeft, ArrowRight, BadgeCheck, CalendarClock, CircleAlert, Clock, Eye, FileCheck2, Gift, Globe, Info, LoaderCircle, Lock, LogIn, RefreshCw, ShieldCheck } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { AiButton } from "@/features/ai/design/ai-button";
import { AiActionBar } from "@/features/ai/design/ai-generate";
import { AiPanel } from "@/features/ai/design/ai-surface";
import { useUser } from "@/features/auth/use-user";
import { targetLabel, type TargetLocation } from "@/lib/ads-platform/targeting";
import { deviceSignals } from "@/lib/security/device-signals";
import {
  APPLICATION_STATE_LABELS,
  APPLICATION_STEPS,
  applicationState,
  destinationHost,
  detailsProblems,
  normalizeDestination,
  TEXT_LIMITS,
  type ApplicationStep,
} from "@/lib/ads-platform/application";
import type { CampaignStatus } from "@/lib/ads-platform/catalog";
import { checkDestinationUrl } from "@/lib/ads-platform/creative-validation";
import { adMessage } from "@/lib/ads-platform/messages";
import { IMAGE_MIN_DWELL_SECONDS } from "@/lib/ads-platform/rotation";
import { isSocialDestination, STUDIO_PLACEMENT } from "@/lib/ads-platform/studio";
import {
  bestPromotion,
  estimate,
  formatMoney,
  formatSpecs,
  fromOffer,
  maxPlacements,
  offeredDurations,
  offeredFormats,
  offeredPlacements,
  isStripFormat,
  recommendedSize,
  STRIP_GUIDANCE,
  type AdCatalog,
  type Estimate,
} from "@/lib/ads-platform/offer";
import { offeredViewsDurations, snapTarget, viewsDiscountPercent, viewsRateFor, viewsTermsOf, type PricingModel, type ViewsTerms } from "@/lib/ads-platform/views-pricing";
import { ADVERTISING_RULES, ADVERTISING_RULES_VERSION, AUTOMATED_VALIDATION_NOTICE, RULES_CHECKBOX_TEXT } from "@/lib/ads-platform/rules";
import { cn } from "@/lib/utils";

import { AdPreview } from "./ad-preview";
import { AdFlowRail, CampaignSummaryCard, Chip, FIRST_STEP_OF, formatIcon, Notice, OptionCard, phaseOf, Row, runtimeLabel, StepTitle } from "./advertise-ui";
import { loadAdCatalog } from "./catalog-client";
import { loadReach, reachLabel, type Reach } from "./reach-client";
import type { UploadedCreative } from "./creative-step";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import { LocationPicker } from "./location-picker";
import { loadApplicationTargets, loadMyApplications, type MyApplication } from "./my-applications-client";
import { storedRefCode } from "./referral-capture";
import { TrialNotice, trialOff, useTrial } from "./trial-notice";
import { freeAlternatives, isFull, loadSlotAvailability, nextFreeLabel, type SlotAvailability } from "./slot-availability-client";
import { guaranteeText, ViewsPicker, viewsEstimate } from "./views-picker";
import { FromPrice } from "./from-price";
import { usePaymentRegion } from "@/features/payments/use-payment-region";

/**
 * The advertiser application — eight steps on one page.
 *
 * The form lives HERE (and in sessionStorage, so a sign-in round trip or a
 * reload loses nothing). The server is called only at checkpoints: the upload
 * step (a draft is created so the file has a home), "Save draft", and
 * "Continue to Payment". No price, no menu, no validation is fetched per tap
 * or keystroke — the menu is one cached read of `ad_catalog`.
 */

const STORE = "frenz.advertise.form.v1";

/** One analytics event, batched by the collector (loaded on demand, never on first paint). */
function trackAd(type: "advertise_application_started" | "advertise_application_completed", props: Record<string, unknown>) {
  void import("@/lib/analytics/client").then((m) => m.track(type, props)).catch(() => {});
}

/**
 * The upload step (file reading, posters, the signed PUT with progress) is only
 * needed at step 4, so it is its own chunk (owner brief §64) — fetched while the
 * advertiser is on Duration, one step ahead, so it is normally ready on arrival.
 * The placeholder has the drop zone's height, so nothing jumps when it lands.
 */
const loadCreativeStep = () => import("./creative-step").then((m) => m.CreativeStep);
const CreativeStep = dynamic(loadCreativeStep, {
  ssr: false,
  loading: () => <div aria-hidden className="mt-4 h-[11rem] animate-pulse rounded-[1.6rem] bg-muted motion-reduce:animate-none" />,
});

interface Form {
  step: ApplicationStep;
  formatCode: string | null;
  placementCodes: string[];
  durationId: string | null;
  campaignId: string | null;
  savedKey: string | null;
  creative: UploadedCreative | null;
  name: string;
  businessName: string;
  headline: string;
  description: string;
  destination: string;
  /** Part 2 (0240): bought by days (the original product) or by views */
  pricingModel: PricingModel;
  targetViews: number | null;
  /** 0325: where it may show. Empty = every location. */
  targets: TargetLocation[];
  /** the advertiser changed it here: only then is it sent, so a copied campaign's targets are never overwritten */
  targetsTouched: boolean;
}

const EMPTY: Form = {
  targets: [],
  targetsTouched: false,
  pricingModel: "fixed_period",
  targetViews: null,
  step: "format",
  formatCode: null,
  placementCodes: [],
  durationId: null,
  campaignId: null,
  savedKey: null,
  creative: null,
  name: "",
  businessName: "",
  headline: "",
  description: "",
  destination: "",
};

function readStored(): Form | null {
  try {
    const raw = sessionStorage.getItem(STORE);
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Form>) } : null;
  } catch {
    return null;
  }
}

const choiceKey = (f: Pick<Form, "formatCode" | "placementCodes" | "durationId" | "pricingModel" | "targetViews">) =>
  // a fixed-period draft keeps its old key, so drafts saved before Part 2 are not re-sent for nothing
  JSON.stringify(f.pricingModel === "views_based" ? [f.formatCode, f.placementCodes, f.durationId, "views", f.targetViews] : [f.formatCode, f.placementCodes, f.durationId]);

/** Durations this form may choose: the views periods for a views campaign, the priced ones otherwise. */
function durationsFor(f: Pick<Form, "pricingModel" | "placementCodes">, cat: AdCatalog) {
  return f.pricingModel === "views_based" ? offeredViewsDurations(cat) : offeredDurations(cat, f.placementCodes);
}

/** Every chosen placement's views rate, or null when one of them doesn't sell views. */
function viewsRates(cat: AdCatalog, terms: ViewsTerms | null, codes: readonly string[], target?: number | null): number[] | null {
  if (!terms || codes.length === 0) return null;
  // 0242: the rate depends on the target once volume tiers exist
  const rates = codes.map((c) => viewsRateFor(cat, terms, c, target ?? terms.minTarget));
  return rates.every((r): r is number => r !== null) ? rates : null;
}

type ApiResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string; facts?: Record<string, unknown> };

async function api<T>(path: string, method: "POST" | "DELETE", body: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as (T & { error?: string; message?: string; facts?: Record<string, unknown> }) | null;
    if (!res.ok || !json) return { ok: false, code: json?.error ?? "server", message: json?.message ?? adMessage("server"), facts: json?.facts };
    return { ok: true, data: json };
  } catch {
    return { ok: false, code: "network", message: "You appear to be offline. Please check your connection and try again." };
  }
}

/** Keep only choices the current catalog still sells. Returns the problems found. */
function reconcile(form: Form, cat: AdCatalog): { form: Form; notes: string[] } {
  const notes: string[] = [];
  const f = { ...form };
  if (f.formatCode && !offeredFormats(cat).some((x) => x.code === f.formatCode)) {
    notes.push(adMessage("format_unavailable"));
    return { form: { ...EMPTY, campaignId: f.campaignId, name: f.name, businessName: f.businessName }, notes };
  }
  if (f.formatCode) {
    const ok = new Set(offeredPlacements(cat, f.formatCode).map((p) => p.code));
    const kept = f.placementCodes.filter((c) => ok.has(c)).slice(0, maxPlacements(cat));
    if (kept.length !== f.placementCodes.length) notes.push(adMessage("placement_unavailable"));
    f.placementCodes = kept;
  }
  // Part 2: a views campaign whose terms are gone (switched off, placement opted out) goes back to days
  const terms = viewsTermsOf(cat);
  if (f.pricingModel === "views_based" && !viewsRates(cat, terms, f.placementCodes)) {
    if (f.placementCodes.length) notes.push(adMessage(terms ? "views_not_offered" : "views_pricing_disabled"));
    f.pricingModel = terms ? f.pricingModel : "fixed_period";
  }
  if (f.pricingModel === "views_based" && terms) f.targetViews = snapTarget(terms, f.targetViews ?? terms.minTarget);
  // 0242: fixed-period sales switched off — a fixed draft moves to views (the only way to buy)
  if (f.pricingModel === "fixed_period" && cat.settings.fixed_enabled === false && terms) {
    f.pricingModel = "views_based";
    f.targetViews = snapTarget(terms, f.targetViews ?? terms.minTarget);
    if (f.placementCodes.length) notes.push(adMessage("fixed_pricing_disabled"));
  }
  if (f.durationId && !durationsFor(f, cat).some((d) => d.id === f.durationId)) {
    notes.push(adMessage("duration_unavailable"));
    f.durationId = null;
  }
  const order = APPLICATION_STEPS.indexOf(f.step);
  const firstGap = !f.formatCode ? 0 : f.placementCodes.length === 0 ? 1 : !f.durationId ? 2 : order;
  if (firstGap < order) f.step = APPLICATION_STEPS[firstGap]!;
  return { form: f, notes };
}

export function AdvertiseWizard() {
  const { user, loading: userLoading } = useUser();
  const [cat, setCat] = useState<AdCatalog | null | undefined>(undefined);
  const [form, setForm] = useState<Form>(EMPTY);
  // 0211: measured reach per place (one cached request, shared with the /advertise page)
  const [reach, setReach] = useState<Reach | null>(null);
  useEffect(() => {
    void loadReach().then(setReach);
  }, []);
  // 0241: free slots per placement — one cached read per visit (null = unknown, the wizard behaves as before)
  const [slots, setSlots] = useState<Map<string, SlotAvailability> | null>(null);
  useEffect(() => {
    void loadSlotAvailability().then(setSlots);
  }, []);
  const [hydrated, setHydrated] = useState(false);
  const resumeRef = useRef<((a: MyApplication, targets: TargetLocation[]) => void) | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const region = usePaymentRegion();
  /*
    2026-10-10 (owner: "make admin account can make ad without going through
    payment for testing"): an admin sees "Publish as test" at checkout. The
    server decides (/api/ads/advertiser/test-publish answers 404 to anyone
    else); this only chooses whether to show the button.
  */
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetch("/api/ads/advertiser/viewer")
      .then((r) => (r.ok ? r.json() : { admin: false }))
      .then((d: { admin?: boolean }) => alive && setIsAdmin(!!d.admin))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [locked, setLocked] = useState<{ total: number; currency: string; quoteId: string; expiresAt: string; trialCreditMinor?: number } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [mine, setMine] = useState<MyApplication[] | null>(null);
  // 0334: a slideshow's preview is its local slides, in order
  const [localPreview, setLocalPreview] = useState<{ src: string; mediaType: "image" | "video"; slides?: string[] } | null>(null);
  /** §59: the held price ran out before payment opened — say so, never re-quote silently. */
  const [sessionExpired, setSessionExpired] = useState(false);
  /** The server's price differed from the estimate on screen — shown, then the next tap pays it. */
  const [priceUpdated, setPriceUpdated] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);

  // §69: a local preview is an object URL — release it when the page goes
  const previewUrl = useRef<string | null>(null);
  previewUrl.current = localPreview?.src ?? null;
  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );

  // the menu (one cached read) and the saved form
  useEffect(() => {
    void loadAdCatalog().then((c) => {
      setCat(c);
      const stored = readStored();
      if (c && stored) {
        const r = reconcile(stored, c);
        setForm(r.form);
        setNotes(r.notes);
      }
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(STORE, JSON.stringify(form));
    } catch {
      /* private mode: the form still works for this visit */
    }
  }, [form, hydrated]);

  /*
    0325: "Run again" (the end-of-campaign email, or the campaign page). Copies it on the server into a new draft and opens
    that. The query is taken off the address first, so a reload can never make a second copy. A signed-out visitor signs in and
    comes straight back.
  */
  const copying = useRef(false);
  useEffect(() => {
    if (!hydrated || userLoading || copying.current) return;
    const from = new URLSearchParams(window.location.search).get("copy");
    if (!from) return;
    if (!user) {
      window.location.assign(`/login?next=${encodeURIComponent(`/advertise/create?copy=${from}`)}`);
      return;
    }
    copying.current = true;
    window.history.replaceState(null, "", "/advertise/create");
    void (async () => {
      const r = await api<{ campaignId: string }>("/api/ads/advertiser/manage", "POST", { action: "copy", campaignId: from });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      const [{ applications }, targets] = await Promise.all([loadMyApplications(), loadApplicationTargets(r.data.campaignId)]);
      setMine(applications);
      const made = applications.find((a) => a.id === r.data.campaignId);
      if (made) resumeRef.current?.(made, targets);
    })();
  }, [hydrated, userLoading, user]);

  // a signed-in member's own drafts (RLS read) — once
  useEffect(() => {
    if (!user || mine !== null) return;
    void loadMyApplications().then((r) => {
      setMine(r.applications);
      if (r.businessName) setForm((f) => (f.businessName ? f : { ...f, businessName: r.businessName! }));
    });
  }, [user, mine]);

  // a message that answers a tap on the sticky CTA must not sit hidden under it
  useEffect(() => {
    if (!sessionExpired && !priceUpdated && !error) return;
    const el = [...(topRef.current?.querySelectorAll("[data-pay-alert]") ?? [])].at(-1);
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => el?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" }));
  }, [sessionExpired, priceUpdated, error]);

  // warm the upload chunk one step early (no request of our own — a static file)
  useEffect(() => {
    if (form.step === "duration" || form.step === "creative") void loadCreativeStep();
  }, [form.step]);

  const update = useCallback((patch: Partial<Form>) => {
    setError(null);
    setLocked(null);
    setPriceUpdated(false);
    setSessionExpired(false);
    setForm((f) => ({ ...f, ...patch }));
  }, []);

  const go = useCallback((step: ApplicationStep) => {
    setError(null);
    setForm((f) => ({ ...f, step }));
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, []);

  // the member's free trial (one request, shared with the notice) — a hook, so above the early returns
  const trial = useTrial(!!user);

  if (cat === undefined || !hydrated) return <WizardSkeleton />;
  if (cat === null || offeredFormats(cat).length === 0) return <Unavailable />;

  const format = cat.formats.find((f) => f.code === form.formatCode) ?? null;
  const placements = format ? offeredPlacements(cat, format.code) : [];
  // Part 2: views terms from the live catalog (null = views not sold, or the database has no 0240)
  const terms = viewsTermsOf(cat);
  const views = form.pricingModel === "views_based";
  const target = views && terms ? snapTarget(terms, form.targetViews ?? terms.minTarget) : null;
  const rates = viewsRates(cat, terms, form.placementCodes, target);
  const durations = durationsFor(form, cat);
  // 0246: the volume discount for this many views (0 below the admin's first step)
  const discountPct = terms && target !== null ? viewsDiscountPercent(terms, target) : 0;
  // 0242: a total under the admin's minimum checkout can't be bought (the server refuses it too)
  const belowMin = views && !!terms && !!rates && target !== null && viewsEstimate(target, rates, discountPct) < terms.minCheckoutMinor;
  const est: Estimate | null = !form.durationId
    ? null
    : views
      ? rates && target !== null && !belowMin && durations.some((d) => d.id === form.durationId)
        ? { currency: cat.settings.display_currency, lines: [], subtotal: viewsEstimate(target, rates), discount: viewsEstimate(target, rates) - viewsEstimate(target, rates, discountPct), total: viewsEstimate(target, rates, discountPct) }
        : null
      : estimate(cat, form.placementCodes, form.durationId);
  /*
    The unused free trial, off the total BEFORE checkout (owner, 2026-11-27: "show minus their free trial balance and
    not the full payment amount"). `est` itself stays the full price — it is what the server's quote is checked against
    (quote.total + trialCreditMinor === est.total), so only what is SHOWN subtracts it.
  */
  const estTrial = est ? trialOff(trial, est.total, views) : 0;
  const stepIndex = APPLICATION_STEPS.indexOf(form.step);
  const multi = maxPlacements(cat) > 1;
  const dest = normalizeDestination(form.destination);
  const destOk = checkDestinationUrl(dest).status === "valid";
  const host = destOk ? destinationHost(dest) : null;
  // 0337: Apps Studio shows apps and websites only (lib/ads-platform/studio.ts) — said here, before the server refuses it
  const studioSocial = destOk && form.placementCodes.includes(STUDIO_PLACEMENT) && isSocialDestination(dest);
  const problems = detailsProblems(form);

  /** Create or update the draft on the server — only when the choices changed. */
  const checkpoint = async (withDetails = false): Promise<string | null> => {
    const key = choiceKey(form);
    if (form.campaignId && form.savedKey === key && !withDetails && !form.targetsTouched) return form.campaignId;
    setBusy("save");
    const r = await api<{ campaignId: string }>("/api/ads/advertiser/draft", "POST", {
      campaignId: form.campaignId,
      formatCode: form.formatCode,
      placementCodes: form.placementCodes,
      durationId: form.durationId,
      name: form.name,
      businessName: form.businessName,
      // Part 2: only a views draft names its model, so a fixed one is sent exactly as before
      ...(form.pricingModel === "views_based" ? { pricingModel: "views_based", targetViews: target } : {}),
      // 0325: sent only when changed here, cleaned on the server
      ...(form.targetsTouched ? { targetLocations: form.targets } : {}),
    });
    setBusy(null);
    if (!r.ok) {
      setError(r.message);
      if (r.code === "not_found" || r.code === "not_editable") update({ campaignId: null, savedKey: null, creative: null });
      return null;
    }
    // §34: the application began — the first draft exists on the server
    if (!form.campaignId) trackAd("advertise_application_started", { format: form.formatCode });
    // a format change on the server removes the old creative - mirror it
    const formatChanged = form.campaignId && form.creative && form.savedKey && JSON.parse(form.savedKey)[0] !== form.formatCode;
    setForm((f) => ({ ...f, campaignId: r.data.campaignId, savedKey: key, creative: formatChanged ? null : f.creative }));
    setSavedAt(Date.now());
    return r.data.campaignId;
  };

  const next = async () => {
    const order = APPLICATION_STEPS;
    if (form.step === "duration" && user) {
      if (!(await checkpoint())) return;
    }
    go(order[Math.min(order.length - 1, stepIndex + 1)]!);
  };

  /**
   * "Continue to Payment" — ONE tap: lock the price (a server quote), then ask
   * the server for the checkout the payment router chose, and go. The button
   * stays disabled from the first tap until the page leaves, so a double tap
   * can never open two payments (the server refuses a second one too). The
   * amount is never sent — only which campaign and which quote.
   *
   * Two stops, both shown rather than worked around (owner brief §59):
   *  · a held price that has run out → "Your payment session expired", and the
   *    advertiser reviews the campaign again; never a silent re-quote;
   *  · a server price that differs from the estimate on screen (the menu is
   *    cached for five minutes) → the new price is shown, and the NEXT tap pays
   *    it. The price a person sees is the price they pay.
   */
  const pay = async () => {
    if (!form.campaignId || !rulesAccepted || busy || !est) return;
    let quote = locked;
    if (quote && Date.parse(quote.expiresAt) <= Date.now() + 30_000) {
      setLocked(null);
      setSessionExpired(true);
      return;
    }
    if (!quote) {
      quote = await submit();
      if (!quote) return;
      // 0325: the free credit is a known difference from the estimate, not a price change
      if (quote.total + (quote.trialCreditMinor ?? 0) !== est.total || quote.currency !== est.currency) {
        setPriceUpdated(true);
        return;
      }
    }
    const campaignId = form.campaignId;
    const quoteId = quote.quoteId;
    /*
      Owner 2026-12-11: something to pay opens the region page — Africa → Korapay (the server checks the pick against
      the device's own location), the rest of the world → paid from the Frenz Coin wallet (funded with crypto), then the
      payment status page. A campaign the free credit covers in full needs no pick.
    */
    if (quote.total > 0) {
      const statusPage = (reference: string) => `/advertise/payment?reference=${encodeURIComponent(reference)}`;
      region.open({
        title: "Pay for your ad",
        priceUsdCents: quote.currency === "USD" ? quote.total : null,
        africa: async () => {
          const r = await api<{ url?: string; reference: string }>("/api/ads/payment/create", "POST", { campaignId, quoteId, region: "africa" });
          if (!r.ok) return { ok: false, error: r.code === "server" || r.code === "network" ? adMessage("payment_not_started") : r.message };
          return { ok: true, url: r.data.url ?? statusPage(r.data.reference) };
        },
        world: async () => {
          const r = await api<{ reference: string }>("/api/ads/payment/create", "POST", { campaignId, quoteId, region: "world" });
          if (!r.ok) {
            const facts = r.facts as { neededCents?: number; availableCents?: number } | undefined;
            return { ok: false, error: r.message, neededCents: r.code === "wallet_insufficient" ? facts?.neededCents : undefined, availableCents: facts?.availableCents };
          }
          window.location.assign(statusPage(r.data.reference));
          return { ok: true, message: "Paid from your wallet." };
        },
      });
      return;
    }
    setBusy("pay");
    const r = await api<{ url?: string; verifying?: boolean; reference: string; free?: boolean; campaignId?: string }>("/api/ads/payment/create", "POST", { campaignId, quoteId });
    if (!r.ok) {
      setBusy(null);
      if (r.code === "quote_expired" || r.code === "quote_invalid" || r.code === "not_payable") {
        setLocked(null);
        setSessionExpired(true);
        return;
      }
      setError(r.code === "server" || r.code === "network" ? adMessage("payment_not_started") : r.message);
      return;
    }
    // 0325: the free credit covered it all. No checkout, and it now waits for an admin.
    if (r.data.free) {
      window.location.assign(`/advertise/campaigns?c=${encodeURIComponent(r.data.campaignId ?? form.campaignId)}`);
      return;
    }
    if (r.data.url) {
      window.location.assign(r.data.url);
      return; // stays busy: the page is leaving
    }
    window.location.assign(`/advertise/payment?reference=${encodeURIComponent(r.data.reference)}`);
  };

  /** Admin test publish: submit (lock the review) if needed, then publish at no charge — recorded as a test, never revenue. */
  const testPublish = async () => {
    if (!form.campaignId || busy) return;
    setError(null);
    const quote = locked ?? (await submit());
    if (!quote || !form.campaignId) return;
    setBusy("test");
    const r = await api<{ status?: string; note?: string | null }>("/api/ads/advertiser/test-publish", "POST", { campaignId: form.campaignId });
    setBusy(null);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    window.location.assign("/advertise/campaigns");
  };

  /** §59 "Review Campaign": a fresh menu (prices and promotions may have moved), then the review again. */
  const reviewAgain = async () => {
    setBusy("refresh");
    const fresh = await loadAdCatalog(Date.now(), { fresh: true });
    setBusy(null);
    if (fresh) {
      const r = reconcile(form, fresh);
      setCat(fresh);
      setForm(r.form);
      setNotes(r.notes);
    }
    setSessionExpired(false);
    setPriceUpdated(false);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const submit = async (): Promise<{ total: number; currency: string; quoteId: string; expiresAt: string; trialCreditMinor?: number } | null> => {
    if (!form.campaignId || !rulesAccepted) return null;
    if (!(await checkpoint(true))) return null;
    setBusy("submit");
    // 0325: the trial's abuse check, and the referral link they followed. Neither can hold up a campaign.
    const signals = await deviceSignals().catch(() => null);
    const r = await api<{ currency: string; total: number; quoteId: string; expiresAt: string; trialCreditMinor?: number }>("/api/ads/advertiser/submit", "POST", {
      referralCode: storedRefCode(),
      deviceId: signals?.deviceId ?? null,
      fingerprint: signals?.fingerprint ?? null,
      campaignId: form.campaignId,
      name: form.name,
      businessName: form.businessName,
      headline: form.headline,
      // the strip has no description (owner, 2026-10-10): its words are in the image
      description: format && isStripFormat(format) ? "" : form.description,
      destinationUrl: dest,
      rulesAccepted,
      rulesVersion: ADVERTISING_RULES_VERSION,
    });
    setBusy(null);
    if (!r.ok) {
      setError(r.message);
      if (r.code === "rules_outdated") setRulesAccepted(false);
      return null;
    }
    const q = { total: r.data.total, currency: r.data.currency, quoteId: r.data.quoteId, expiresAt: r.data.expiresAt, trialCreditMinor: r.data.trialCreditMinor ?? 0 };
    // §34: the application is complete — submitted, price locked, ready to pay
    trackAd("advertise_application_completed", { format: form.formatCode, placements: form.placementCodes.length });
    setLocked(q);
    return q;
  };

  const discard = async () => {
    if (busy) return;
    setBusy("discard");
    if (form.campaignId) await api("/api/ads/advertiser/draft", "DELETE", { campaignId: form.campaignId });
    setBusy(null);
    setForm(EMPTY);
    setLocalPreview(null);
    setRulesAccepted(false);
    setMine(null);
  };

  const resume = (a: MyApplication, targets: TargetLocation[] = []) => {
    const c = a.creative;
    const model: Pick<Form, "pricingModel" | "targetViews"> = a.targetViews ? { pricingModel: "views_based", targetViews: a.targetViews } : { pricingModel: "fixed_period", targetViews: null };
    const merged: Form = {
      ...EMPTY,
      step: c ? "details" : "creative",
      formatCode: a.formatCode,
      placementCodes: a.placementCodes,
      durationId: a.durationId,
      campaignId: a.id,
      savedKey: choiceKey({ formatCode: a.formatCode, placementCodes: a.placementCodes, durationId: a.durationId, ...model }),
      ...model,
      // 0337: a website-only Studio ad may have no picture
      creative: c && (c.media_url || c.media_type === "link")
        ? { ...(c.media_type === "link" ? { site: { url: c.destination_url ?? "", title: c.headline ?? "", description: c.description ?? "", siteName: "" } } : {}), id: c.id, mediaType: c.media_type, mediaUrl: c.media_url ?? "", thumbnailUrl: c.thumbnail_url, width: c.width, height: c.height, durationSeconds: c.duration_seconds === null ? null : Number(c.duration_seconds), sizeBytes: c.file_size_bytes }
        : null,
      name: a.name,
      businessName: form.businessName,
      headline: c?.headline ?? "",
      description: c?.description ?? "",
      destination: c?.destination_url ?? "",
      targets,
      targetsTouched: false,
    };
    const r = reconcile(merged, cat);
    setForm(r.form);
    setNotes(r.notes);
    setLocalPreview(null);
  };
  resumeRef.current = resume;

  const canContinue: Record<ApplicationStep, boolean> = {
    format: !!format,
    placement: form.placementCodes.length > 0 && !form.placementCodes.some((c) => isFull(slots?.get(c))),
    duration: !!form.durationId && durations.some((d) => d.id === form.durationId) && (!views || (!!rates && target !== null && !belowMin)),
    creative: !!form.creative,
    details: destOk && !studioSocial && Object.keys(problems).length === 0,
    preview: true,
    rules: rulesAccepted,
    review: rulesAccepted,
  };

  const previewCreative = localPreview
    ? { src: localPreview.src, mediaType: localPreview.mediaType, slides: localPreview.slides, durationSeconds: form.creative?.durationSeconds }
    : form.creative && (form.creative.mediaType !== "link" || form.creative.mediaUrl)
      ? {
          src: form.creative.mediaUrl,
          // a slideshow previews as its slides (or its cover, when only the cover is known)
          mediaType: form.creative.mediaType === "video" ? ("video" as const) : ("image" as const),
          slides: form.creative.slides ?? undefined,
          poster: form.creative.thumbnailUrl,
          durationSeconds: form.creative.durationSeconds,
        }
      : null;

  return (
    <div ref={topRef} className="scroll-mt-20">
      {region.gate}
      <AdFlowRail phase={phaseOf(form.step)} onGo={(ph) => ph !== "payment" && go(FIRST_STEP_OF[ph])} />

      {notes.length ? (
        <div className="mt-4 space-y-2">
          {notes.map((n) => (
            <Notice key={n} icon={Info} tone="amber">
              {n}
            </Notice>
          ))}
        </div>
      ) : null}

      {!cat.settings.applications_open ? (
        <div className="mt-4">
          <Notice icon={CalendarClock} tone="indigo">
            Advertising opens soon. You can prepare your ad now and save it as a draft.
          </Notice>
        </div>
      ) : null}

      {/* ── 1 · format ── */}
      {form.step === "format" ? (
        <section>
          {mine && mine.length > 0 ? <Drafts apps={mine} cat={cat} onResume={resume} /> : null}
          <StepTitle title="Choose your ad format" sub="How your ad appears on Frenzsave. You can preview it before you pay." />
          <div className="mt-4 space-y-2.5" role="radiogroup" aria-label="Ad format">
            {offeredFormats(cat).map((f) => {
              const offer = fromOffer(cat, f.code);
              const card = (
                <OptionCard
                  key={f.code}
                  icon={formatIcon(f.code)}
                  title={f.name}
                  selected={form.formatCode === f.code}
                  onSelect={() =>
                    update(
                      form.formatCode === f.code
                        ? {}
                        : { formatCode: f.code, placementCodes: [], durationId: null, name: form.name || `${f.name} campaign` },
                    )
                  }
                  trailing={<FromPrice offer={offer} currency={cat.settings.display_currency} />}
                >
                  {f.description}
                  <span className="mt-2 flex flex-wrap gap-1.5">
                    {formatSpecs(f).map((s) => (
                      <Chip key={s}>{s}</Chip>
                    ))}
                  </span>
                </OptionCard>
              );
              return form.formatCode === f.code ? (
                <div key={f.code} className="space-y-2.5">
                  {card}
                  <HowItLooks>
                    <AdPreview format={f} creative={null} sponsor="" headline="" description="" host={null} example compact />
                  </HowItLooks>
                </div>
              ) : (
                card
              );
            })}
          </div>
        </section>
      ) : null}

      {/* ── 2 · placement ── */}
      {form.step === "placement" && format ? (
        <section>
          <StepTitle
            title="Where should it appear?"
            sub={multi ? `Choose up to ${maxPlacements(cat)} places for your ${format.name.toLowerCase()}.` : `Choose where your ${format.name.toLowerCase()} appears.`}
          />
          <div className="mt-4 space-y-2.5" role={multi ? "group" : "radiogroup"} aria-label="Placement">
            {placements.map((p) => {
              const on = form.placementCodes.includes(p.code);
              const atLimit = multi && !on && form.placementCodes.length >= maxPlacements(cat);
              // 0241 (owner 2026-10-12): every slot taken — not bookable now; say when one should open
              const a = slots?.get(p.code);
              const noSlot = isFull(a);
              return (
                <div key={p.code}>
                  <OptionCard
                    multi={multi}
                    title={p.name}
                    selected={on}
                    disabled={atLimit || (noSlot && !on)}
                    badge={noSlot ? <Chip tone="amber">All {a!.capacity} slots taken</Chip> : null}
                    onSelect={() => {
                      const codes = multi ? (on ? form.placementCodes.filter((c) => c !== p.code) : [...form.placementCodes, p.code]) : [p.code];
                      const stillPriced = durationsFor({ pricingModel: form.pricingModel, placementCodes: codes }, cat).some((d) => d.id === form.durationId);
                      update({ placementCodes: codes, durationId: stillPriced ? form.durationId : null });
                    }}
                  >
                    {p.description}
                    {/* 0211: the measured reach of each place, and what All slots adds — or nothing when there is not enough data */}
                    {p.code === "all_slots" ? (
                      <span className="mt-1 block text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">Most reach — guaranteed more than any single slot.</span>
                    ) : null}
                    {reachLabel(reach, p.code) ? <span className="mt-0.5 block text-[12px] text-muted-foreground">{reachLabel(reach, p.code)}</span> : null}
                    {noSlot && nextFreeLabel(a) ? <span className="mt-1 block text-[12px] font-semibold text-amber-800 dark:text-amber-200">Next slot expected {nextFreeLabel(a)}</span> : null}
                  </OptionCard>
                  {noSlot ? <SlotAlert placementCode={p.code} signedIn={!!user} /> : null}
                </div>
              );
            })}
          </div>
          {/* a full placement already chosen (a draft from before it filled): point at the ones with room */}
          {form.placementCodes.some((c) => isFull(slots?.get(c))) ? (
            <div className="mt-3">
              <Notice icon={CircleAlert} tone="amber">
                {adMessage("placement_full")}
                {freeAlternatives(slots, placements.map((p) => p.code), form.placementCodes).length ? (
                  <>
                    {" "}Available now:{" "}
                    {freeAlternatives(slots, placements.map((p) => p.code), form.placementCodes)
                      .map((c) => cat.placements.find((p) => p.code === c)?.name ?? c)
                      .join(", ")}
                    .
                  </>
                ) : null}
              </Notice>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ── 3 · duration ── */}
      {form.step === "duration" ? (
        <section>
          {/* Part 2: two ways to buy, side by side, only when the admin sells views */}
          {terms ? (
            <>
              <StepTitle title="How do you want to buy?" sub="Pay for the views you want, or for the days your ad runs." />
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Campaign type">
                <OptionCard
                  icon={Eye}
                  title="Choose Your Views"
                  badge={<Chip tone="indigo">Reach</Chip>}
                  selected={views}
                  disabled={!rates}
                  onSelect={() => {
                    if (views) return;
                    const ok = offeredViewsDurations(cat).some((d) => d.id === form.durationId);
                    update({ pricingModel: "views_based", targetViews: snapTarget(terms, form.targetViews ?? terms.minTarget), durationId: ok ? form.durationId : null });
                  }}
                >
                  {rates ? "Set your target reach and pay for the views you want." : adMessage("views_not_offered")}
                </OptionCard>
                <OptionCard
                  icon={CalendarClock}
                  title="Choose Your Duration"
                  badge={<Chip>Time</Chip>}
                  selected={!views}
                  // 0242: the admin switched fixed-period sales off — shown as off, never hidden
                  disabled={cat.settings.fixed_enabled === false}
                  onSelect={() => {
                    if (!views) return;
                    const ok = offeredDurations(cat, form.placementCodes).some((d) => d.id === form.durationId);
                    update({ pricingModel: "fixed_period", durationId: ok ? form.durationId : null });
                  }}
                >
                  {cat.settings.fixed_enabled === false ? adMessage("fixed_pricing_disabled") : "Keep your ad running for the campaign period you choose."}
                </OptionCard>
              </div>
            </>
          ) : null}
          {views && terms && rates ? (
            <ViewsPicker
              cat={cat}
              terms={terms}
              rates={rates}
              placementNames={form.placementCodes.map((c) => cat.placements.find((p) => p.code === c)?.name ?? c)}
              durations={durations}
              target={target ?? terms.minTarget}
              durationId={form.durationId}
              onTarget={(n) => update({ targetViews: n })}
              onDuration={(id) => update({ durationId: id })}
            />
          ) : (
          <>
          <StepTitle title="How long should it run?" sub="You're buying campaign time: your ad stays eligible to be shown for this many days." />
          <div className="mt-3">
            <Notice icon={Clock}>
              Campaign length isn&apos;t how long one ad stays on screen.{format?.rotation_seconds ? ` A picture shows for ${Math.max(format.rotation_seconds, IMAGE_MIN_DWELL_SECONDS)} seconds and a video plays to its end before the next ad;` : ""} your campaign keeps running for the days you choose.
            </Notice>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3" role="radiogroup" aria-label="Campaign duration">
            {durations.map((d) => {
              const on = form.durationId === d.id;
              const e = estimate(cat, form.placementCodes, d.id);
              const promo = form.placementCodes[0] ? bestPromotion(cat, form.placementCodes[0], d.id) : null;
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => update({ durationId: d.id })}
                  className={cn(
                    "relative flex min-h-[6.5rem] flex-col items-start justify-between rounded-[1.3rem] bg-card p-3.5 text-left ring-1 ring-inset transition-[box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400",
                    on ? "ring-2 ring-indigo-500 shadow-[0_12px_30px_-20px_rgba(79,70,229,0.6)]" : "ring-black/[0.08] hover:ring-indigo-200 dark:ring-white/10",
                  )}
                >
                  <span className="text-[17px] font-bold tracking-[-0.02em]">{d.name}</span>
                  {promo && promo.extra_days > 0 ? (
                    <span className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-bold text-emerald-700 dark:text-emerald-300">
                      <Gift className="h-3 w-3" aria-hidden /> +{promo.extra_days} bonus {promo.extra_days === 1 ? "day" : "days"}
                    </span>
                  ) : null}
                  {e ? (
                    <span className="mt-2 text-[13px] font-semibold tabular-nums text-muted-foreground">
                      {e.discount > 0 ? <s className="mr-1 font-normal opacity-70">{formatMoney(e.subtotal, e.currency)}</s> : null}
                      {formatMoney(e.total, e.currency)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {form.placementCodes[0] && form.durationId ? <PromoLine cat={cat} placement={form.placementCodes[0]} durationId={form.durationId} /> : null}
          </>
          )}
          <LocationPicker targets={form.targets} onChange={(targets) => update({ targets, targetsTouched: true })} />
          {user ? <TrialNotice cat={cat} placementCodes={form.placementCodes} viewsBased={form.pricingModel === "views_based"} /> : null}
          {!userLoading && !user ? (
            <div className="mt-4">
              <Notice icon={LogIn}>Next you&apos;ll upload your creative. You&apos;ll need to sign in to your Frenzsave account for that — your choices are kept.</Notice>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ── 4 · creative ── */}
      {form.step === "creative" && format ? (
        <section>
          <StepTitle title="Upload your creative" sub={isStripFormat(format) ? STRIP_GUIDANCE : (format.recommendation ?? undefined)} />
          {!user ? (
            <SignInCard />
          ) : (
            <CreativeStep
              format={format}
              current={form.creative}
              ensureDraft={() => checkpoint()}
              onUploaded={(c, local) => {
                // 0337: a website-only ad fills the link and the words from the site itself — the advertiser can still edit the words
                update(
                  c.site
                    ? { creative: c, destination: c.site.url, headline: form.headline || c.site.title, description: form.description || c.site.description, businessName: form.businessName || c.site.siteName }
                    : { creative: c },
                );
                setLocalPreview((old) => {
                  if (old) for (const u of new Set([old.src, ...(old.slides ?? [])])) URL.revokeObjectURL(u);
                  return local;
                });
              }}
              recommended={recommendedSize(format)}
            />
          )}
          <div className="mt-5">
            <HowItLooks>
              {previewCreative ? (
                <AdPreview format={format} creative={previewCreative} sponsor={form.businessName} headline={form.headline} description={form.description} host={host} compact />
              ) : (
                <AdPreview format={format} creative={null} sponsor="" headline="" description="" host={null} example compact />
              )}
            </HowItLooks>
          </div>
        </section>
      ) : null}

      {/* ── 5 · details ── */}
      {form.step === "details" ? (
        <section>
          <StepTitle title="Where should people go?" sub="The page people reach when they tap your ad." />
          <div className="mt-4 space-y-4">
            <Field label="Destination URL" htmlFor="ad-dest" error={form.destination && !destOk ? adMessage("url_invalid") : studioSocial ? adMessage("studio_social_link") : null}>
              <input
                id="ad-dest"
                type="url"
                inputMode="url"
                autoComplete="url"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="https://yourbusiness.com"
                value={form.destination}
                onChange={(e) => update({ destination: e.target.value })}
                onBlur={() => form.destination && update({ destination: normalizeDestination(form.destination) })}
                className={inputClass}
              />
              {host ? (
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <Globe className="h-3.5 w-3.5" aria-hidden /> Destination: {host}
                </p>
              ) : null}
            </Field>
            <Field label="Campaign name" htmlFor="ad-name" hint="Only you see this." error={form.name ? null : problems.name}>
              <input id="ad-name" value={form.name} maxLength={TEXT_LIMITS.name} onChange={(e) => update({ name: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Business or brand name" htmlFor="ad-brand" hint="Shown on your ad as “Sponsored · …”." error={form.businessName ? null : problems.businessName}>
              <input id="ad-brand" value={form.businessName} maxLength={TEXT_LIMITS.businessName} autoComplete="organization" onChange={(e) => update({ businessName: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Headline" htmlFor="ad-headline" hint="Optional" count={[form.headline.length, TEXT_LIMITS.headline]}>
              <input id="ad-headline" value={form.headline} maxLength={TEXT_LIMITS.headline} onChange={(e) => update({ headline: e.target.value })} className={inputClass} />
            </Field>
            {format && isStripFormat(format) ? null : (
              <Field label="Description" htmlFor="ad-desc" hint="Optional" count={[form.description.length, TEXT_LIMITS.description]}>
                <textarea id="ad-desc" rows={3} value={form.description} maxLength={TEXT_LIMITS.description} onChange={(e) => update({ description: e.target.value })} className={cn(inputClass, "h-auto resize-none py-3")} />
              </Field>
            )}
          </div>
        </section>
      ) : null}

      {/* ── 6 · preview ── */}
      {form.step === "preview" && format ? (
        <section>
          <StepTitle title="Preview your ad" sub="This is your real creative, at this format's real proportions." />
          <div className="mt-5">
            <AdPreview format={format} creative={previewCreative} sponsor={form.businessName} headline={form.headline} description={form.description} host={host} />
          </div>
          <p className="mt-4 text-center text-[12.5px] text-muted-foreground">Preview — actual placement may vary slightly by device.</p>
        </section>
      ) : null}

      {/* ── 7 · rules ── */}
      {form.step === "rules" ? (
        <section>
          <StepTitle title="Advertising Rules" sub="Every ad on Frenzsave follows these rules, so people can trust what they tap." />
          <AiPanel className="mt-4 divide-y divide-border/70 p-0 dark:ring-white/10 sm:p-0">
            {ADVERTISING_RULES.map((r) => (
              <details key={r.id} className="group px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold [&::-webkit-details-marker]:hidden">
                  {r.title}
                  <span className="text-muted-foreground transition-transform group-open:rotate-90" aria-hidden>
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </summary>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{r.intro}</p>
                {r.items.length ? (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[13px] text-muted-foreground">
                    {r.items.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                ) : null}
              </details>
            ))}
          </AiPanel>
          <Link href="/advertise/rules" target="_blank" rel="noopener" prefetch={false} className="mt-3 inline-flex min-h-[2.75rem] items-center gap-1.5 text-[13.5px] font-semibold text-indigo-700">
            View Advertising Rules <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
          <RulesCheckbox checked={rulesAccepted} onChange={setRulesAccepted} />
        </section>
      ) : null}

      {/* ── 8 · review: the payment page (owner brief §53) ── */}
      {form.step === "review" && format ? (
        <section>
          <StepTitle title="Review and pay" sub="Check your campaign once more. You'll pay on a secure checkout page." />
          {(() => {
            const duration = cat.durations.find((d) => d.id === form.durationId) ?? null;
            const promo = est?.lines.find((l) => l.promotion)?.promotion ?? null;
            const extra = est ? Math.max(0, ...est.lines.map((l) => l.extraDays)) : 0;
            // before the price is locked, the unused free trial already comes off what they see (2026-11-27)
            const total = locked ? formatMoney(locked.total, locked.currency as AdCatalog["settings"]["display_currency"]) : est ? formatMoney(est.total - estTrial, est.currency) : null;
            return (
              <CampaignSummaryCard
                className="mt-4"
                name={form.name}
                placements={form.placementCodes.map((c) => cat.placements.find((p) => p.code === c)?.name ?? c)}
                format={format.name}
                runtime={
                  views && target !== null
                    ? `${target.toLocaleString("en-US")} views · ${duration?.name ?? "—"} planned period`
                    : runtimeLabel(duration?.days, extra)
                }
                promotion={promo ? `${promo.name}${est && est.discount > 0 ? ` · ${formatMoney(est.discount, est.currency)} off` : ""}` : null}
                total={total}
                was={!locked && est && est.discount > 0 ? formatMoney(est.subtotal, est.currency) : null}
                details={
                  <div className="space-y-0.5">
                    {views && rates ? (
                      <>
                        <Row muted label="Pricing" value="By views" />
                        <Row muted label="Price per 1,000 views" value={rates.map((r) => formatMoney(r, cat.settings.display_currency)).join(" · ")} />
                        <Row muted label="Currency" value={cat.settings.display_currency} />
                      </>
                    ) : null}
                    {est && est.lines.length > 1
                      ? est.lines.map((l) => (
                          <Row key={l.placementCode} muted label={cat.placements.find((p) => p.code === l.placementCode)?.name ?? l.placementCode} value={formatMoney(l.list, est.currency)} />
                        ))
                      : null}
                    <Row muted label="Creative" value={form.creative ? `${form.creative.mediaType === "video" ? "Video" : form.creative.mediaType === "slides" ? `Slideshow · ${form.creative.slides?.length ?? "2–5"} images` : "Image"}${form.creative.width ? ` · ${form.creative.width} × ${form.creative.height}` : ""}${form.creative.durationSeconds ? ` · ${Math.round(form.creative.durationSeconds)} s` : ""}` : "—"} />
                    <Row muted label="Destination" value={host ?? "—"} />
                    <Row muted label="Locations" value={form.targets.length ? form.targets.map(targetLabel).join(" · ") : "All locations"} />
                        {locked?.trialCreditMinor ? (
                      <Row muted label="Free trial credit" value={`−${formatMoney(locked.trialCreditMinor, locked.currency as AdCatalog["settings"]["display_currency"])}`} />
                    ) : !locked && est && estTrial > 0 ? (
                      <Row muted label="Free trial credit" value={`−${formatMoney(estTrial, est.currency)}`} />
                    ) : null}
                  </div>
                }
              />
            );
          })()}
          {views && terms ? (
            <div className="mt-3">
              <Notice icon={ShieldCheck}>
                <strong>Delivery protection.</strong> {guaranteeText(terms)} It covers qualifying ad views — not clicks, sales or unique people.{" "}
                <Link href="/advertise/rules#views-delivery" target="_blank" rel="noopener" prefetch={false} className="font-semibold underline underline-offset-2">
                  Delivery terms
                </Link>
              </Notice>
            </div>
          ) : null}
          {!est ? (
            <div className="mt-3">
              <Notice icon={CircleAlert} tone="rose">
                {adMessage("no_price")}
              </Notice>
            </div>
          ) : null}

          {/* payment method — the provider's own page; no SDK is loaded here (§65) */}
          <div className="mt-3 flex items-start gap-3 rounded-[1.4rem] bg-card p-4 ring-1 ring-inset ring-black/[0.07] dark:ring-white/10">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-indigo-600 dark:text-indigo-300" aria-hidden>
              <Lock className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold">Secure checkout</span>
              <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">You&apos;ll choose how to pay on our payment partner&apos;s secure page. Nothing is charged until you confirm there.</span>
            </span>
          </div>

          {isAdmin ? (
            <div className="mt-3 rounded-[1.4rem] bg-amber-500/10 p-4 ring-1 ring-inset ring-amber-500/30">
              <p className="text-[14px] font-semibold">Admin test</p>
              <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">
                Publish this campaign without paying, to test how it serves. It is recorded at no charge, marked as a test, and never counted as revenue.
              </p>
              <AiButton variant="secondary" size="sm" className="mt-3" onClick={() => void testPublish()} disabled={!rulesAccepted || !!busy} aria-busy={busy === "test"}>
                {busy === "test" ? "Publishing test…" : "Publish as test (no charge)"}
              </AiButton>
            </div>
          ) : null}

          <p className="mt-3 flex items-center gap-2 text-[13px] font-semibold text-emerald-700 dark:text-emerald-300">
            <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden /> Advertising Rules {rulesAccepted ? "accepted" : "not accepted yet"}
          </p>
          <p className="mt-2 text-[12.5px] leading-snug text-muted-foreground">
            <ShieldCheck className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-indigo-600 dark:text-indigo-300" aria-hidden />
            {AUTOMATED_VALIDATION_NOTICE}
          </p>

          {locked && !sessionExpired ? (
            <div className="mt-3" data-pay-alert={priceUpdated ? "" : undefined}>
              <Notice icon={FileCheck2} tone="emerald">
                {priceUpdated ? (
                  <>
                    <strong>The price was updated to {formatMoney(locked.total, locked.currency as AdCatalog["settings"]["display_currency"])}.</strong> This is the price you&apos;ll pay. Continue when you&apos;re ready.
                  </>
                ) : (
                  <>Price confirmed and held until {new Date(locked.expiresAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}. You haven&apos;t been charged.</>
                )}
              </Notice>
            </div>
          ) : null}

          {sessionExpired ? (
            <div data-pay-alert className="mt-4 rounded-[1.4rem] bg-card p-4 ring-1 ring-inset ring-amber-200 dark:ring-amber-400/30" role="alert">
              <p className="flex items-center gap-2 text-[15px] font-bold">
                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-300" aria-hidden /> Your payment session expired
              </p>
              <p className="mt-1 text-[13px] text-muted-foreground">The campaign price or promotion may have changed. You haven&apos;t been charged.</p>
              <AiButton variant="secondary" size="sm" className="mt-3" onClick={() => void reviewAgain()} disabled={!!busy} icon={busy === "refresh" ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <RefreshCw className="h-4 w-4" />}>
                Review Campaign
              </AiButton>
            </div>
          ) : null}
        </section>
      ) : null}

      {error ? (
        <div className="mt-4" data-pay-alert>
          <Notice icon={CircleAlert} tone="rose">
            {error}
          </Notice>
        </div>
      ) : null}

      {/* ── actions ── */}
      {form.step === "review" ? (
        <>
          <div className="mt-5">
            <AiButton variant="secondary" size="sm" onClick={() => go("rules")} disabled={!!busy} icon={<ArrowLeft className="h-4 w-4" />}>
              Back
            </AiButton>
          </div>
          {/*
            The Frenz AI sticky action bar (the generate screens' own), so the
            payment CTA stays in reach on a phone (§60). Its glass is the AI
            surface's light fill; on this page it follows the app's theme.
          */}
          <AiActionBar className="dark:[&_.ai-glass]:bg-card/90 dark:[&_.ai-glass]:ring-white/10">
            {(() => {
              const shown = locked && !sessionExpired ? { total: locked.total, currency: locked.currency as AdCatalog["settings"]["display_currency"] } : est ? { total: est.total - estTrial, currency: est.currency } : null;
              const label = busy === "save" || busy === "submit" ? "Preparing Payment…" : busy === "pay" ? "Opening Secure Checkout…" : "Continue to Payment";
              const working = busy === "save" || busy === "submit" || busy === "pay";
              return (
                <>
                  {/* the total steps aside while the button speaks, so its label is never cut (the price is in the card above) */}
                  {shown && !working ? (
                    <span className="min-w-0 shrink-0 max-[359px]:hidden">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Total</span>
                      <span className="block font-brand text-[1.15rem] font-bold leading-tight tabular-nums">{formatMoney(shown.total, shown.currency)}</span>
                    </span>
                  ) : null}
                  <AiButton
                    size="lg"
                    className="min-w-0 flex-1 max-[379px]:px-4 max-[379px]:text-[15px]"
                    onClick={() => void pay()}
                    disabled={!rulesAccepted || !!busy || !est || sessionExpired}
                    aria-busy={working}
                    iconEnd={working ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <ArrowRight className="h-4 w-4" />}
                  >
                    {label}
                  </AiButton>
                  <span className="sr-only" role="status" aria-live="polite">
                    {working ? label : ""}
                  </span>
                </>
              );
            })()}
          </AiActionBar>
        </>
      ) : (
        <div className="mt-6 flex items-center gap-2.5">
          {stepIndex > 0 ? (
            <AiButton variant="secondary" onClick={() => go(APPLICATION_STEPS[stepIndex - 1]!)} icon={<ArrowLeft className="h-4 w-4" />} aria-label="Back">
              Back
            </AiButton>
          ) : null}
          <div className="flex-1" />
          <AiButton
            size="lg"
            onClick={() => void next()}
            disabled={!canContinue[form.step] || !!busy || (form.step === "creative" && !user)}
            iconEnd={busy === "save" ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <ArrowRight className="h-4 w-4" />}
          >
            Continue
          </AiButton>
        </div>
      )}

      {est && stepIndex >= 2 && form.step !== "review" ? (
        <p className="mt-3 text-right text-[12.5px] text-muted-foreground">
          Estimated total{" "}
          {estTrial > 0 ? <s className="mr-1 tabular-nums opacity-70">{formatMoney(est.total, est.currency)}</s> : null}
          <strong className="tabular-nums text-foreground">{formatMoney(est.total - estTrial, est.currency)}</strong>
          {estTrial > 0 ? <span className="ml-1 text-emerald-600 dark:text-emerald-400">· free trial applied</span> : null}
        </p>
      ) : null}

      {user && form.campaignId ? (
        <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 pt-4 text-[12.5px] text-muted-foreground">
          <span>{savedAt ? "Draft saved" : "Saved as a draft"}</span>
          <span className="flex items-center gap-1">
            {/* instant feedback on the server-backed actions (owner, 2026-10-08: "respond instantly … show the button loading") */}
            <button type="button" onClick={() => void checkpoint(true)} disabled={!!busy} aria-busy={busy === "save"} className="inline-flex min-h-[2.75rem] items-center gap-1.5 px-2 font-semibold text-indigo-700 disabled:opacity-60 dark:text-indigo-300">
              {busy === "save" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {busy === "save" ? "Saving…" : "Save draft"}
            </button>
            <button type="button" onClick={() => void discard()} disabled={!!busy} aria-busy={busy === "discard"} className="inline-flex min-h-[2.75rem] items-center gap-1.5 px-2 font-semibold text-rose-600 disabled:opacity-60">
              {busy === "discard" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
              {busy === "discard" ? "Discarding…" : "Discard"}
            </button>
          </span>
        </div>
      ) : null}
    </div>
  );
}

const inputClass =
  "h-12 w-full rounded-2xl bg-card px-4 text-[15px] ring-1 ring-inset ring-black/[0.1] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:ring-white/15 dark:placeholder:text-slate-500";

function Field({ label, htmlFor, hint, error, count, children }: { label: string; htmlFor: string; hint?: string; error?: string | null; count?: [number, number]; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-[13.5px] font-semibold">
          {label}
          {hint ? <span className="ml-1.5 font-normal text-muted-foreground">{hint}</span> : null}
        </label>
        {count ? <span className={cn("text-[11.5px] tabular-nums", count[0] > count[1] ? "text-rose-600" : "text-muted-foreground")}>{count[0]}/{count[1]}</span> : null}
      </div>
      {children}
      {error ? <p className="mt-1.5 text-[12.5px] font-medium text-rose-600">{error}</p> : null}
    </div>
  );
}

/** A quiet frame around a live preview, with its honest caption. */
function HowItLooks({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-[1.4rem] bg-gradient-to-b from-slate-50 to-indigo-50/50 px-4 pb-3 pt-4 ring-1 ring-inset ring-slate-200/70 dark:from-white/[0.03] dark:to-indigo-500/[0.06] dark:ring-white/10">
      <p className="mb-3 text-center text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">How your ad will look</p>
      {children}
      <p className="mt-3 text-center text-[11.5px] text-muted-foreground">Preview — actual placement may vary slightly by device.</p>
    </div>
  );
}

function RulesCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cn("mt-4 flex cursor-pointer items-start gap-3 rounded-[1.3rem] p-4 ring-1 ring-inset transition-colors", checked ? "bg-indigo-50/60 ring-indigo-300 dark:bg-indigo-500/12 dark:ring-indigo-400/40" : "bg-card ring-black/[0.1] dark:ring-white/15")}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-600" />
      <span className="text-[13.5px] leading-relaxed">{RULES_CHECKBOX_TEXT}</span>
    </label>
  );
}

function PromoLine({ cat, placement, durationId }: { cat: AdCatalog; placement: string; durationId: string }) {
  const p = bestPromotion(cat, placement, durationId);
  if (!p) return null;
  const parts = [p.extra_days > 0 ? `+${p.extra_days} bonus ${p.extra_days === 1 ? "day" : "days"}` : null, p.discount_percent > 0 ? `${p.discount_percent}% off` : null].filter(Boolean);
  return (
    <div className="mt-3">
      <Notice icon={Gift} tone="emerald">
        <strong>{p.name}</strong> — {parts.join(" and ")}
        {p.ends_at ? ` · ends ${new Date(p.ends_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
      </Notice>
    </div>
  );
}

function Drafts({ apps, cat, onResume }: { apps: MyApplication[]; cat: AdCatalog; onResume: (a: MyApplication) => void }) {
  return (
    <div className="mb-6 mt-4">
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Continue where you left off</p>
      <div className="mt-2 space-y-2">
        {apps.slice(0, 4).map((a) => {
          const state = applicationState(a.status as CampaignStatus, a.creative ? [a.creative] : []);
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onResume(a)}
              className="flex w-full items-center gap-3 rounded-[1.2rem] bg-card p-3 text-left ring-1 ring-inset ring-black/[0.08] hover:ring-indigo-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 dark:ring-white/10"
            >
              <span className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-violet-100 to-sky-100">
                {a.creative?.thumbnail_url || (a.creative?.media_type === "image" && a.creative.media_url) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a small storage thumbnail
                  <img src={(a.creative.thumbnail_url || a.creative.media_url)!} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">{a.name}</span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {cat.formats.find((f) => f.code === a.formatCode)?.name ?? "Ad"} · {APPLICATION_STATE_LABELS[state]}
                </span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SLOT_ALERTS = "frenz.ads.slot-alerts.v1";
const alertsAsked = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(SLOT_ALERTS) ?? "[]") as string[];
  } catch {
    return [];
  }
};

/**
 * 0241 (owner 2026-10-12): "turn on push and email notifications to get
 * notified when the slot is open". One tap: the answer shows at once, the
 * browser is asked for push inside that tap (it must be), and the server
 * records the request — email is sent either way. Remembered for the visit,
 * so a back-swipe shows the same state without asking again.
 */
function SlotAlert({ placementCode, signedIn }: { placementCode: string; signedIn: boolean }) {
  const [state, setState] = useState<"idle" | "on" | "failed">(() => (typeof window !== "undefined" && alertsAsked().includes(placementCode) ? "on" : "idle"));
  const [pushNote, setPushNote] = useState<string | null>(null);
  if (!signedIn) {
    return (
      <TapOnceLink href={`/login?next=${encodeURIComponent("/advertise/create")}`} className="ml-4 mt-1.5 inline-flex min-h-[2.5rem] items-center text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
        Sign in to be told when a slot opens →
      </TapOnceLink>
    );
  }
  if (state === "on") {
    return (
      <p className="ml-4 mt-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-700 dark:text-emerald-300" role="status">
        <BadgeCheck className="h-4 w-4" aria-hidden /> We&apos;ll tell you by email{pushNote ?? " and push"} when a slot opens.
      </p>
    );
  }
  const ask = () => {
    setState("on"); // drawn first; the server confirms
    // push permission has to be asked inside the tap itself
    void import("@/features/notifications/push")
      .then((m) => m.enablePush())
      .then((s) => setPushNote(s === "subscribed" ? null : " (push is off on this device)"))
      .catch(() => setPushNote(" (push is off on this device)"));
    void fetch("/api/ads/advertiser/slot-alert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ placementCode }) })
      .then((r) => {
        if (!r.ok && r.status !== 409) throw new Error(String(r.status));
        try {
          sessionStorage.setItem(SLOT_ALERTS, JSON.stringify([...new Set([...alertsAsked(), placementCode])]));
        } catch {
          /* private mode: the answer still shows for this page */
        }
      })
      .catch(() => setState("failed"));
  };
  return (
    <button type="button" onClick={ask} className="ml-4 mt-1.5 inline-flex min-h-[2.5rem] items-center gap-1.5 text-[12.5px] font-semibold text-indigo-700 dark:text-indigo-300">
      <Clock className="h-4 w-4" aria-hidden />
      {state === "failed" ? "Couldn't set that up — try again" : "Notify me by push and email when a slot opens"}
    </button>
  );
}

function SignInCard() {
  return (
    <AiPanel className="mt-4 text-center">
      <LogIn className="mx-auto h-6 w-6 text-indigo-600" aria-hidden />
      <p className="mt-2 text-[15px] font-semibold">Sign in to upload your creative</p>
      <p className="mt-1 text-[13px] text-muted-foreground">Use your Frenzsave account — the same one you use every day. Your choices so far are kept.</p>
      <TapOnceLink href={`/login?next=${encodeURIComponent("/advertise/create")}`} className="ai-btn ai-btn--primary mt-4 inline-flex">
        Sign in to continue
      </TapOnceLink>
    </AiPanel>
  );
}

function Unavailable() {
  return (
    <AiPanel className="mt-2 text-center">
      <CalendarClock className="mx-auto h-6 w-6 text-indigo-600" aria-hidden />
      <p className="mt-2 text-[15px] font-semibold">Advertising isn&apos;t available right now</p>
      <p className="mt-1 text-[13px] text-muted-foreground">No ad formats are open for booking at the moment. Please check back soon.</p>
    </AiPanel>
  );
}

/** The rail and the first step's shape, so nothing jumps when the menu arrives (§67). */
function WizardSkeleton() {
  return (
    <div aria-busy className="animate-pulse motion-reduce:animate-none">
      <div className="flex justify-between px-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="flex min-h-[44px] flex-col items-center">
            <span className="h-7 w-7 rounded-full bg-secondary" />
          </span>
        ))}
      </div>
      <span className="mx-[10%] mt-1 block h-[3px] rounded-full bg-secondary" />
      <span className="mt-4 block h-7 w-2/3 rounded-full bg-secondary" />
      <span className="mt-2 block h-4 w-1/2 rounded-full bg-muted" />
      {[0, 1, 2].map((i) => (
        <span key={i} className="mt-3 block h-24 rounded-[1.4rem] bg-muted" />
      ))}
    </div>
  );
}
