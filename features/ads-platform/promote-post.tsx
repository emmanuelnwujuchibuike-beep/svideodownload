"use client";

import { CalendarDays, Eye, Globe2, LogIn, Megaphone, Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { usePaymentRegion } from "@/features/payments/use-payment-region";
import { adMessage } from "@/lib/ads-platform/messages";
import { formatMoney } from "@/lib/ads-platform/offer";
import { ADVERTISING_RULES_VERSION, RULES_CHECKBOX_TEXT } from "@/lib/ads-platform/rules";
import type { TargetLocation } from "@/lib/ads-platform/targeting";
import type { PromoteMenu } from "@/lib/sdk/types";
import { cn } from "@/lib/utils";

import { Notice, OptionCard, StepTitle } from "./advertise-ui";
import { LocationPicker } from "./location-picker";

/**
 * Promote a post on the website (owner, 2026-12-19, "just like TikTok and Snapchat"): the post itself becomes the ad,
 * everywhere it fits — nothing to upload. By days or by views, how long, how many views, where, then the locked price
 * and the same payment as any ad (Africa → card, the rest of the world → the wallet). The server decides the price:
 * by days the page shows the admin's own Everywhere price; by views, the rate, until the quote is locked.
 */
type Model = "fixed_period" | "views_based";
type Quote = { quoteId: string; expiresAt: string; currency: string; total: number; trialCreditMinor?: number };

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; message: string; code: string | null }> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } }).catch(() => null);
  const d = (await res?.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (res?.ok && d) return { ok: true, data: d };
  return { ok: false, message: d?.message ?? adMessage("server"), code: d?.error ?? null };
}

function presetsOf(v: NonNullable<PromoteMenu["menu"]["views"]>): number[] {
  const out: number[] = [];
  for (const k of [1, 5, 10, 50, 100]) {
    const n = Math.ceil((v.min * k) / v.step) * v.step;
    if (n <= v.max && !out.includes(n)) out.push(n);
  }
  return out;
}

export function PromotePost() {
  const [postId, setPostId] = useState<string | null>(null);
  const [m, setM] = useState<PromoteMenu | null | undefined>(undefined);
  const [loadErr, setLoadErr] = useState<{ text: string; signIn: boolean } | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("post");
    setPostId(id);
    if (!id) return setM(null);
    void call<PromoteMenu>(`/api/ads/promote?post=${encodeURIComponent(id)}`).then((r) => {
      if (r.ok) setM(r.data);
      else {
        setLoadErr({ text: r.message, signIn: r.code === "sign_in" });
        setM(null);
      }
    });
  }, []);

  if (m === undefined) return <div className="mt-8 h-40 animate-pulse rounded-[1.4rem] bg-secondary motion-reduce:animate-none" />;
  if (!m) {
    return (
      <div className="mt-6 space-y-3">
        <Notice icon={loadErr?.signIn ? LogIn : Megaphone} tone={loadErr?.signIn ? "indigo" : "amber"}>
          {loadErr?.text ?? (postId ? "This post can't be promoted." : "Open one of your posts and choose Promote.")}
        </Notice>
        {loadErr?.signIn ? (
          <Link href={`/login?next=${encodeURIComponent(`/advertise/promote?post=${postId ?? ""}`)}`} className="inline-flex rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
            Sign in
          </Link>
        ) : null}
      </div>
    );
  }
  return (
    <>
      <StepTitle title="Promote your post" sub="Your post becomes the ad — nothing to upload. It shows everywhere on Frenz that fits it." />
      <Preview m={m} />
      {m.problem ? (
        <div className="mt-4">
          <Notice icon={Megaphone} tone="amber">{m.problem}</Notice>
        </div>
      ) : !m.menu.enabled || (!m.menu.periods.length && !m.menu.views) ? (
        <div className="mt-4">
          <Notice icon={Megaphone} tone="amber">Promoting a post isn&apos;t available right now.</Notice>
        </div>
      ) : !m.placements.length ? (
        <div className="mt-4">
          <Notice icon={Megaphone} tone="amber">There&apos;s no ad space that fits this post right now.</Notice>
        </div>
      ) : (
        <Form m={m} />
      )}
    </>
  );
}

function Preview({ m }: { m: PromoteMenu }) {
  const names = m.placements.map((p) => p.name);
  const cut = m.post.kind === "video" && m.post.durationSec ? m.placements.map((p) => p.playSeconds).filter((s): s is number => typeof s === "number" && s < (m.post.durationSec ?? 0)) : [];
  return (
    <div className="mt-5 flex gap-4 rounded-[1.4rem] bg-card p-4 ring-1 ring-inset ring-black/[0.08] dark:ring-white/10">
      <div className="relative h-32 w-24 shrink-0 overflow-hidden rounded-xl bg-secondary">
        {/* eslint-disable-next-line @next/next/no-img-element -- the post's own CDN thumbnail */}
        {m.post.thumbnailUrl ? <img src={m.post.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : null}
        <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-white">Sponsored</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{m.post.kind === "video" ? "Video ad" : "Photo ad"} · from your post</p>
        {m.post.caption ? <p className="mt-1 line-clamp-2 text-[15px] font-semibold">{m.post.caption}</p> : null}
        <p className="mt-1.5 text-[13px] text-muted-foreground">Shows in {names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ")}</p>
        {cut.length ? <p className="mt-1 text-[13px] text-muted-foreground">Plays the first {Math.min(...cut)}s, then &ldquo;Watch full video&rdquo; opens your post.</p> : null}
      </div>
    </div>
  );
}

function Form({ m }: { m: PromoteMenu }) {
  const views = m.menu.views;
  const models: Model[] = [...(m.menu.periods.length ? (["fixed_period"] as const) : []), ...(views?.periods.length ? (["views_based"] as const) : [])];
  const [model, setModel] = useState<Model>(models[0] ?? "fixed_period");
  const periods = model === "views_based" ? (views?.periods ?? []).map((p) => ({ id: p.duration_id, name: p.name, price: null as number | null })) : m.menu.periods.map((p) => ({ id: p.duration_id, name: p.name, price: p.price_minor as number | null }));
  const [durationId, setDurationId] = useState<string | null>(periods[0]?.id ?? null);
  const presets = useMemo(() => (views ? presetsOf(views) : []), [views]);
  const [target, setTarget] = useState<number>(presets[1] ?? presets[0] ?? 0);
  const [targets, setTargets] = useState<TargetLocation[]>([]);
  const [rules, setRules] = useState(false);
  const [made, setMade] = useState<{ key: string; id: string } | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const region = usePaymentRegion();
  const key = JSON.stringify([model, durationId, model === "views_based" ? target : null, targets]);
  const change = (fn: () => void) => {
    fn();
    setQuote(null);
    setErr(null);
  };
  const step = (dir: 1 | -1) => views && change(() => setTarget((t) => Math.min(views.max, Math.max(views.min, Math.round(t / views.step) * views.step + dir * views.step))));

  const getPrice = async () => {
    if (!durationId || busy) return;
    setBusy(true);
    setErr(null);
    let id = made?.key === key ? made.id : null;
    if (!id) {
      if (made) void fetch("/api/ads/advertiser/draft", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaignId: made.id }) }).catch(() => undefined);
      const r = await call<{ campaignId: string }>("/api/ads/promote", { method: "POST", body: JSON.stringify({ postId: m.post.id, pricingModel: model, durationId, targetViews: model === "views_based" ? target : null, targetLocations: targets }) });
      if (!r.ok) {
        setBusy(false);
        return setErr(r.message);
      }
      id = r.data.campaignId;
      setMade({ key, id });
    }
    const q = await call<Quote>("/api/ads/promote/submit", { method: "POST", body: JSON.stringify({ campaignId: id, rulesAccepted: rules, rulesVersion: ADVERTISING_RULES_VERSION }) });
    setBusy(false);
    if (!q.ok) {
      if (q.code === "rules_outdated") setRules(false);
      return setErr(q.message);
    }
    setQuote(q.data);
  };

  const pay = () => {
    if (!quote || !made) return;
    const send = async (r: "africa" | "world" | null) => {
      // a quote the free credit covers in full is started with no region (the payment route refuses one)
      const res = await fetch("/api/ads/payment/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaignId: made.id, quoteId: quote.quoteId, ...(r ? { region: r } : {}) }) }).catch(() => null);
      const d = (await res?.json().catch(() => null)) as { url?: string; reference?: string; free?: boolean; message?: string; error?: string; facts?: { neededCents?: number; availableCents?: number } } | null;
      return { res, d };
    };
    const statusPage = (reference: string | undefined) => `/advertise/payment?reference=${encodeURIComponent(reference ?? "")}`;
    if (quote.total <= 0) {
      setBusy(true);
      void send(null).then(({ res, d }) => {
        setBusy(false);
        if (!res?.ok || !d) return setErr(d?.message ?? adMessage("server"));
        window.location.href = "/advertise/campaigns";
      });
      return;
    }
    region.open({
      title: "Pay for your promotion",
      priceUsdCents: quote.currency === "USD" ? quote.total : null,
      africa: async () => {
        const { res, d } = await send("africa");
        if (!res?.ok || !d) return { ok: false, error: d?.message ?? adMessage("server") };
        return { ok: true, url: d.url ?? statusPage(d.reference) };
      },
      world: async () => {
        const { res, d } = await send("world");
        if (!res?.ok || !d) return { ok: false, error: d?.message ?? adMessage("server"), neededCents: d?.error === "wallet_insufficient" ? d.facts?.neededCents : undefined, availableCents: d?.facts?.availableCents };
        window.location.href = d.free ? "/advertise/campaigns" : statusPage(d.reference);
        return { ok: true, message: "Paid from your wallet." };
      },
    });
  };

  return (
    <div className="mt-6 space-y-6">
      {models.length > 1 ? (
        <section>
          <h3 className="text-[15px] font-semibold">How you pay</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <OptionCard selected={model === "fixed_period"} onSelect={() => change(() => (setModel("fixed_period"), setDurationId(m.menu.periods[0]?.duration_id ?? null)))} icon={CalendarDays} title="By days">
              One price for the days you choose.
            </OptionCard>
            <OptionCard selected={model === "views_based"} onSelect={() => change(() => (setModel("views_based"), setDurationId(views?.periods[0]?.duration_id ?? null)))} icon={Eye} title="By views">
              {views ? `${formatMoney(views.rate_per_1000_minor, "USD")} per 1,000 views.` : null}
            </OptionCard>
          </div>
        </section>
      ) : null}

      {model === "views_based" && views ? (
        <section>
          <h3 className="text-[15px] font-semibold">How many views</h3>
          <div className="mt-2 flex items-center justify-between rounded-[1.4rem] bg-card p-2 ring-1 ring-inset ring-black/[0.08] dark:ring-white/10">
            <button type="button" aria-label="Fewer views" onClick={() => step(-1)} className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary">
              <Minus className="h-4 w-4" />
            </button>
            <span className="text-xl font-bold tabular-nums">{target.toLocaleString("en-US")} views</span>
            <button type="button" aria-label="More views" onClick={() => step(1)} className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary">
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {presets.map((n) => (
              <button key={n} type="button" aria-pressed={n === target} onClick={() => change(() => setTarget(n))} className={cn("rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset", n === target ? "bg-indigo-600 text-white ring-indigo-600" : "bg-card ring-black/[0.1] dark:ring-white/15")}>
                {n.toLocaleString("en-US")}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <h3 className="text-[15px] font-semibold">{model === "views_based" ? "Within" : "How long"}</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {periods.map((p) => (
            <OptionCard key={p.id} selected={p.id === durationId} onSelect={() => change(() => setDurationId(p.id))} title={p.name} trailing={p.price !== null ? <span className="text-[13px] font-semibold tabular-nums">{formatMoney(p.price, "USD")}</span> : null} />
          ))}
        </div>
      </section>

      <section>
        <h3 className="flex items-center gap-1.5 text-[15px] font-semibold">
          <Globe2 className="h-4 w-4" /> Where people see it
        </h3>
        <LocationPicker targets={targets} onChange={(t) => change(() => setTargets(t))} />
      </section>

      <label className={cn("flex cursor-pointer items-start gap-3 rounded-[1.3rem] p-4 ring-1 ring-inset transition-colors", rules ? "bg-indigo-50/60 ring-indigo-300 dark:bg-indigo-500/12 dark:ring-indigo-400/40" : "bg-card ring-black/[0.1] dark:ring-white/15")}>
        <input type="checkbox" checked={rules} onChange={(e) => change(() => setRules(e.target.checked))} className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-600" />
        <span className="text-[13.5px] leading-relaxed">
          {RULES_CHECKBOX_TEXT}{" "}
          <Link href="/advertise/rules" className="font-semibold text-indigo-600 underline-offset-2 hover:underline">
            Read the rules
          </Link>
        </span>
      </label>

      {quote ? (
        <div className="rounded-[1.4rem] bg-card p-4 ring-1 ring-inset ring-black/[0.08] dark:ring-white/10">
          <p className="text-[12.5px] text-muted-foreground">Your price, held for a few minutes</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatMoney(quote.total, quote.currency === "NGN" ? "NGN" : "USD")}</p>
          {quote.trialCreditMinor ? <p className="text-[13px] text-muted-foreground">Free ad credit −{formatMoney(quote.trialCreditMinor, quote.currency === "NGN" ? "NGN" : "USD")}</p> : null}
        </div>
      ) : null}
      {err ? <Notice icon={Megaphone} tone="rose">{err}</Notice> : null}
      {quote ? (
        <button type="button" disabled={busy} onClick={pay} className="w-full rounded-full bg-indigo-600 py-3.5 text-[15px] font-semibold text-white disabled:opacity-50">
          {quote.total > 0 ? "Pay and promote" : "Start my promotion"}
        </button>
      ) : (
        <button type="button" disabled={!rules || !durationId || busy} onClick={() => void getPrice()} className="w-full rounded-full bg-indigo-600 py-3.5 text-[15px] font-semibold text-white disabled:opacity-50">
          {busy ? "Getting your price…" : "Get my price"}
        </button>
      )}
      {region.gate}
    </div>
  );
}
