"use client";

import { AlertTriangle, Eye, FileCheck2, Loader2, PauseCircle, RefreshCw, Save, ShieldCheck, Upload, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin → Wallet → Digital Services (0351, owner spec Phases 9 and 10). Four tabs, each its own job:
 *   Supplier finance · Products · Orders · Financial overview
 * Every figure says where it came from (a supplier API reading with its time, our own records, or "not recorded").
 */

const usd = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money = (minor: number, cur: string | null) => (cur === "USD" || !cur ? usd(minor) : `${cur === "NGN" ? "₦" : `${cur} `}${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init });
  const j = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
  return j;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function useLoad<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api<T>(url));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, reload: load };
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={cn("rounded-2xl border border-border bg-card p-4", className)}>{children}</section>;
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  return m ? <p className={cn("text-xs font-medium", m.ok ? "text-emerald-600" : "text-red-600")}>{m.text}</p> : null;
}
function Btn({ busy, children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button type="button" {...rest} disabled={busy || rest.disabled} className={cn("inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold transition active:scale-95 disabled:opacity-50", className)}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
      {children}
    </button>
  );
}

/* ═══════════════════════════════ Supplier finance ═══════════════════════════════ */

interface Supplier {
  id: "aphrogift" | "dtone";
  name: string;
  enabled: boolean;
  configured: boolean;
  pausedReason: string | null;
  currency: string;
  lowBalanceMinor: number;
  marginBps: number;
  markupCents: number;
  topupsEnabled: boolean;
  topupMarginBps: number;
  topupMarkupCents: number;
  catalogSyncedAt: string | null;
  balance: { minor: number; currency: string; at: string; source: string } | null;
  purchases: { count: number; costMinor: number; costCurrency: string | null; costUsdCents: number; salesCents: number };
  fundings: { verifiedMinor: number; recordedMinor: number; currency: string | null };
  failed30d: number;
}
interface Funding {
  id: string;
  supplierId: string;
  amountMinor: number;
  currency: string;
  fundingReference: string;
  hasEvidence: boolean;
  note: string | null;
  status: "recorded" | "verified" | "rejected";
  createdAt: string;
}

function SupplierCard({ s, reload }: { s: Supplier; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [low, setLow] = useState(String(s.lowBalanceMinor / 100));
  const [marginPct, setMarginPct] = useState(String(s.marginBps / 100));
  const [profit, setProfit] = useState((s.markupCents / 100).toFixed(2));
  const [topupPct, setTopupPct] = useState(String(s.topupMarginBps / 100));
  const [topupFlat, setTopupFlat] = useState((s.topupMarkupCents / 100).toFixed(2));
  const act = async (label: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(label);
    setMsg(null);
    try {
      const r = await fn();
      setMsg({ ok: true, text: typeof r === "string" ? r : ok });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed." });
    } finally {
      setBusy(null);
    }
  };
  const margin = s.purchases.salesCents - s.purchases.costUsdCents;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold">{s.name}</h3>
          <p className="text-xs text-muted-foreground">
            {s.configured ? "API keys present" : "No API keys in the environment"} · {s.enabled ? "On" : "Off"}
            {s.pausedReason ? ` · paused (${s.pausedReason.replace(/_/g, " ")})` : ""}
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input type="checkbox" checked={s.enabled} disabled={!!busy} onChange={(e) => void act("toggle", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, enabled: e.target.checked })), e.target.checked ? "Switched on." : "Switched off.")} />
          Sell from this supplier
        </label>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Prepaid balance</dt>
          <dd className="font-bold">{s.balance ? money(s.balance.minor, s.balance.currency) : "Not read yet"}</dd>
          <dd className="text-[11px] text-muted-foreground">{s.balance ? `from the supplier API, ${ago(s.balance.at)}` : "Read it with Sync balance"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Supplier purchases</dt>
          <dd className="font-bold">
            {s.purchases.count} · {money(s.purchases.costMinor, s.purchases.costCurrency ?? s.currency)}
          </dd>
          <dd className="text-[11px] text-muted-foreground">sold for {usd(s.purchases.salesCents)} · margin {usd(margin)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Funding records</dt>
          <dd className="font-bold">{money(s.fundings.verifiedMinor, s.fundings.currency ?? s.currency)} verified</dd>
          <dd className="text-[11px] text-muted-foreground">{money(s.fundings.recordedMinor, s.fundings.currency ?? s.currency)} recorded, not yet verified</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Failed purchases (30 days)</dt>
          <dd className="font-bold">{s.failed30d}</dd>
        </div>
      </dl>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Btn busy={busy === "bal"} disabled={!s.configured} onClick={() => void act("bal", () => api("/api/admin/store/suppliers", json("POST", { id: s.id, action: "sync_balance" })), "Balance read from the supplier.")}>
          <RefreshCw className="h-3.5 w-3.5" /> Sync balance
        </Btn>
        <Btn busy={busy === "cat"} disabled={!s.configured} onClick={() => void act("cat", async () => { const r = await api<{ seen: number; added: number; delisted: number }>("/api/admin/store/suppliers", json("POST", { id: s.id, action: "sync_catalog" })); return `Catalogue: ${r.seen} products, ${r.added} new on sale at the automatic price, ${r.delisted} no longer listed.`; }, "")}>
          <RefreshCw className="h-3.5 w-3.5" /> Sync catalogue
        </Btn>
        {s.pausedReason ? (
          <Btn busy={busy === "pause"} onClick={() => void act("pause", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, clearPause: true })), "Pause cleared — purchases go to this supplier again.")}>
            <PauseCircle className="h-3.5 w-3.5" /> Clear pause
          </Btn>
        ) : null}
        <label className="flex items-end gap-1.5 text-xs">
          <span className="pb-2 text-muted-foreground">Profit per sale ($)</span>
          <input value={profit} onChange={(e) => setProfit(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-xl border border-border bg-background px-2 text-sm" />
          <Btn busy={busy === "profit"} disabled={!/^\d{1,4}(\.\d{1,2})?$/.test(profit.trim())} onClick={() => void act("profit", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, markupCents: Math.round(Number(profit.trim()) * 100) })), "Profit saved — prices update within 10 minutes.")}>
            <Save className="h-3.5 w-3.5" />
          </Btn>
        </label>
        <label className="flex items-end gap-1.5 text-xs">
          <span className="pb-2 text-muted-foreground">+ Margin %</span>
          <input value={marginPct} onChange={(e) => setMarginPct(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-xl border border-border bg-background px-2 text-sm" />
          <Btn busy={busy === "margin"} disabled={!/^\d{1,3}(\.\d{1,2})?$/.test(marginPct.trim()) || Number(marginPct.trim()) > 100} onClick={() => void act("margin", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, marginBps: Math.round(Number(marginPct.trim()) * 100) })), "Margin saved — prices update within 10 minutes.")}>
            <Save className="h-3.5 w-3.5" />
          </Btn>
        </label>
        <label className="ml-auto flex items-end gap-1.5 text-xs">
          <span className="pb-2 text-muted-foreground">Alert below ({s.currency})</span>
          <input value={low} onChange={(e) => setLow(e.target.value)} inputMode="decimal" className="h-9 w-28 rounded-xl border border-border bg-background px-2 text-sm" />
          <Btn busy={busy === "low"} disabled={!/^\d{1,11}(\.\d{1,2})?$/.test(low.trim())} onClick={() => void act("low", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, lowBalanceMinor: Math.round(Number(low.trim()) * 100) })), "Alert level saved.")}>
            <Save className="h-3.5 w-3.5" />
          </Btn>
        </label>
      </div>
      {s.id === "dtone" ? (
        <fieldset className="mt-3 rounded-2xl border border-border p-3">
          <legend className="px-1 text-xs font-bold">Airtime, data &amp; bills (0358)</legend>
          <p className="text-[11px] text-muted-foreground">Plans are read live from DT One and priced at every request: cost × (1 + fee %), rounded up, + flat amount. A change applies at once. Only fixed-value plans are sold.</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={s.topupsEnabled} disabled={!!busy} onChange={(e) => void act("topups", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, topupsEnabled: e.target.checked })), e.target.checked ? "Top-ups switched on." : "Top-ups switched off.")} />
              Sell airtime, data &amp; bills
            </label>
            <label className="flex items-end gap-1.5 text-xs">
              <span className="pb-2 text-muted-foreground">Fee %</span>
              <input value={topupPct} onChange={(e) => setTopupPct(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-xl border border-border bg-background px-2 text-sm" />
              <Btn busy={busy === "tpct"} disabled={!/^\d{1,2}(\.\d{1,2})?$/.test(topupPct.trim()) || Number(topupPct.trim()) > 50} onClick={() => void act("tpct", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, topupMarginBps: Math.round(Number(topupPct.trim()) * 100) })), "Top-up fee saved.")}>
                <Save className="h-3.5 w-3.5" />
              </Btn>
            </label>
            <label className="flex items-end gap-1.5 text-xs">
              <span className="pb-2 text-muted-foreground">+ Flat ($)</span>
              <input value={topupFlat} onChange={(e) => setTopupFlat(e.target.value)} inputMode="decimal" className="h-9 w-20 rounded-xl border border-border bg-background px-2 text-sm" />
              <Btn busy={busy === "tflat"} disabled={!/^\d{1,3}(\.\d{1,2})?$/.test(topupFlat.trim()) || Number(topupFlat.trim()) > 100} onClick={() => void act("tflat", () => api("/api/admin/store/suppliers", json("PATCH", { id: s.id, topupMarkupCents: Math.round(Number(topupFlat.trim()) * 100) })), "Top-up flat amount saved.")}>
                <Save className="h-3.5 w-3.5" />
              </Btn>
            </label>
          </div>
        </fieldset>
      ) : null}
      <div className="mt-2">
        <Msg m={msg} />
      </div>
    </Card>
  );
}

function FundingForm({ suppliers, reload }: { suppliers: Supplier[]; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const amount = String(fd.get("amount") ?? "").trim();
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(amount)) return setMsg({ ok: false, text: "Enter the amount, e.g. 250000 or 99.50." });
    fd.delete("amount");
    fd.set("amountMinor", String(Math.round(Number(amount) * 100)));
    const file = fd.get("evidence");
    if (file instanceof File && file.size === 0) fd.delete("evidence");
    if (!String(fd.get("note") ?? "").trim()) fd.delete("note");
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/admin/store/fundings", { method: "POST", body: fd });
      setMsg({ ok: true, text: "Recorded. It stays 'recorded' until evidence is attached and you verify it." });
      form.reset();
      reload();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Failed." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <h3 className="text-[15px] font-bold">Record a supplier top-up</h3>
      <p className="text-[12.5px] text-muted-foreground">For a top-up you made at the supplier (bank transfer, card). It is never added to the supplier balance — the balance is always the supplier API reading.</p>
      <form onSubmit={submit} className="mt-3 grid gap-2 sm:grid-cols-2">
        <select name="supplierId" className="h-10 rounded-xl border border-border bg-background px-2 text-sm" defaultValue={suppliers[0]?.id}>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <input name="amount" placeholder="Amount" inputMode="decimal" className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-2 text-sm" />
          <input name="currency" placeholder="NGN" defaultValue={suppliers[0]?.currency} maxLength={3} className="h-10 w-20 rounded-xl border border-border bg-background px-2 text-sm uppercase" />
        </div>
        <input name="fundingReference" placeholder="Funding reference (bank / supplier receipt)" className="h-10 rounded-xl border border-border bg-background px-2 text-sm" />
        <input name="note" placeholder="Note (optional)" className="h-10 rounded-xl border border-border bg-background px-2 text-sm" />
        <label className="flex h-10 items-center gap-2 rounded-xl border border-dashed border-border px-2 text-xs text-muted-foreground sm:col-span-2">
          <Upload className="h-4 w-4" /> Evidence (PNG, JPEG, WebP or PDF, up to 10 MB)
          <input name="evidence" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="min-w-0 flex-1 text-xs" />
        </label>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Btn type="submit" busy={busy} className="bg-primary text-primary-foreground">
            Record top-up
          </Btn>
          <Msg m={msg} />
        </div>
      </form>
    </Card>
  );
}

function FundingHistory({ fundings, reload }: { fundings: Funding[]; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const review = async (id: string, action: "verify" | "reject" | "evidence", file?: File) => {
    const fd = new FormData();
    fd.set("id", id);
    fd.set("action", action);
    if (file) fd.set("evidence", file);
    setBusy(id + action);
    setMsg(null);
    try {
      await api("/api/admin/store/fundings", { method: "PATCH", body: fd });
      setMsg({ ok: true, text: action === "verify" ? "Verified." : action === "reject" ? "Rejected." : "Evidence attached." });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed." });
    } finally {
      setBusy(null);
    }
  };
  const open = async (id: string) => {
    try {
      const r = await api<{ url: string }>(`/api/admin/store/fundings/${id}`);
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed." });
    }
  };
  return (
    <Card>
      <h3 className="text-[15px] font-bold">Funding history</h3>
      <Msg m={msg} />
      {fundings.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No top-ups recorded yet.</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-3">Date</th>
                <th className="pr-3">Supplier</th>
                <th className="pr-3">Amount</th>
                <th className="pr-3">Reference</th>
                <th className="pr-3">Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {fundings.map((f) => (
                <tr key={f.id} className="border-t border-border align-middle">
                  <td className="py-2 pr-3">{when(f.createdAt)}</td>
                  <td className="pr-3">{f.supplierId}</td>
                  <td className="pr-3 font-semibold">{money(f.amountMinor, f.currency)}</td>
                  <td className="pr-3">{f.fundingReference}</td>
                  <td className="pr-3">
                    <span className={cn("rounded-full px-2 py-0.5 font-semibold", f.status === "verified" ? "bg-emerald-100 text-emerald-800" : f.status === "rejected" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800")}>{f.status}</span>
                  </td>
                  <td className="flex flex-wrap gap-1 py-1.5">
                    {f.hasEvidence ? (
                      <Btn onClick={() => void open(f.id)}>
                        <Eye className="h-3.5 w-3.5" /> Evidence
                      </Btn>
                    ) : f.status === "recorded" ? (
                      <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl border border-border px-2 font-semibold">
                        <Upload className="h-3.5 w-3.5" /> Attach
                        <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && void review(f.id, "evidence", e.target.files[0])} />
                      </label>
                    ) : null}
                    {f.status === "recorded" ? (
                      <>
                        <Btn busy={busy === f.id + "verify"} disabled={!f.hasEvidence} title={f.hasEvidence ? "" : "Attach evidence first"} onClick={() => void review(f.id, "verify")}>
                          <FileCheck2 className="h-3.5 w-3.5" /> Verify
                        </Btn>
                        <Btn busy={busy === f.id + "reject"} onClick={() => void review(f.id, "reject")}>
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </Btn>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function SupplierFinanceTab() {
  const sup = useLoad<{ suppliers: Supplier[] }>("/api/admin/store/suppliers");
  const fund = useLoad<{ fundings: Funding[] }>("/api/admin/store/fundings");
  const reload = () => {
    void sup.reload();
    void fund.reload();
  };
  if (sup.error) return <p className="text-sm text-red-600">{sup.error}</p>;
  if (!sup.data) return <p className="text-xs text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-3">
      {sup.data.suppliers.map((s) => (
        <SupplierCard key={s.id} s={s} reload={reload} />
      ))}
      <FundingForm suppliers={sup.data.suppliers} reload={reload} />
      {fund.data ? <FundingHistory fundings={fund.data.fundings} reload={reload} /> : null}
    </div>
  );
}

/* ═══════════════════════════════ Products ═══════════════════════════════ */

interface Product {
  id: string;
  supplierId: string;
  supplierProductId: string;
  name: string;
  brand: string | null;
  category: string;
  iosClass: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  redemptionCountry: string | null;
  instructions: string | null;
  wholesaleMinor: number | null;
  wholesaleCurrency: string | null;
  priceCents: number | null;
  priceAuto: boolean;
  enabled: boolean;
  supplierListed: boolean;
  sort: number;
}

function ProductRow({ p, onSaved }: { p: Product; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(p.name);
  const [price, setPrice] = useState(p.priceCents == null ? "" : (p.priceCents / 100).toFixed(2));
  const [country, setCountry] = useState(p.redemptionCountry ?? "");
  const [category, setCategory] = useState(p.category);
  const [iosClass, setIosClass] = useState(p.iosClass);
  const [face, setFace] = useState(p.faceValueMinor == null ? "" : (p.faceValueMinor / 100).toString());
  const [faceCur, setFaceCur] = useState(p.faceCurrency ?? "");
  const [instr, setInstr] = useState(p.instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (enabled?: boolean, backToAuto?: boolean) => {
    const priceOk = price.trim() === "" || /^\d{1,7}(\.\d{1,2})?$/.test(price.trim());
    const faceOk = face.trim() === "" || /^\d{1,9}(\.\d{1,2})?$/.test(face.trim());
    if (!priceOk || !faceOk) return setMsg({ ok: false, text: "Check the price and value." });
    setBusy(true);
    setMsg(null);
    try {
      await api(
        "/api/admin/store/products",
        json("PATCH", {
          id: p.id,
          name: name.trim(),
          category,
          iosClass,
          // the price is sent only when it changed: saving anything else keeps the automatic price
          ...(backToAuto ? { priceAuto: true } : (price.trim() ? Math.round(Number(price) * 100) : null) !== p.priceCents ? { priceCents: price.trim() ? Math.round(Number(price) * 100) : null } : {}),
          redemptionCountry: country.trim() ? country.trim().toUpperCase() : null,
          faceValueMinor: face.trim() ? Math.round(Number(face) * 100) : null,
          faceCurrency: faceCur.trim() ? faceCur.trim().toUpperCase() : null,
          instructions: instr.trim() || null,
          ...(enabled !== undefined ? { enabled } : {}),
        }),
      );
      setMsg({ ok: true, text: "Saved." });
      onSaved();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border-t border-border py-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-semibold">{p.name}</span>
          <span className="text-muted-foreground">
            {p.supplierId} #{p.supplierProductId} · cost {p.wholesaleMinor == null ? "unknown" : money(p.wholesaleMinor, p.wholesaleCurrency)} · price {p.priceCents == null ? "not set" : usd(p.priceCents)} {p.priceAuto ? "(automatic)" : "(set by hand)"} · {p.redemptionCountry ?? "no country"}
            {p.supplierListed ? "" : " · no longer listed by the supplier"}
          </span>
        </button>
        <label className="flex items-center gap-1.5 font-semibold">
          <input type="checkbox" checked={p.enabled} disabled={busy} onChange={(e) => void save(e.target.checked)} /> On sale
        </label>
      </div>
      {open ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" className="h-9 rounded-xl border border-border bg-background px-2 text-sm sm:col-span-3" />
          <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price in USD" inputMode="decimal" className="h-9 rounded-xl border border-border bg-background px-2 text-sm" />
          <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Redeem in (e.g. US)" maxLength={2} className="h-9 rounded-xl border border-border bg-background px-2 text-sm uppercase" />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 rounded-xl border border-border bg-background px-2 text-sm">
            <option value="gift_card">Gift card</option>
            <option value="subscription">Subscription</option>
            <option value="gaming">Gaming</option>
            <option value="other">Other</option>
          </select>
          <select value={iosClass} onChange={(e) => setIosClass(e.target.value)} title="Only a digital gift card is sold in the iPhone app, paid with coins bought through Apple" className="h-9 rounded-xl border border-border bg-background px-2 text-sm sm:col-span-3">
            <option value="review">iPhone: not classified (not sold in the iPhone app)</option>
            <option value="digital_voucher">iPhone: digital gift card (Apple-bought coins pay)</option>
            <option value="telecom">iPhone: airtime / data / bills (not sold here)</option>
            <option value="physical">iPhone: physical goods (not sold here)</option>
          </select>
          <input value={face} onChange={(e) => setFace(e.target.value)} placeholder="Face value (e.g. 50)" inputMode="decimal" className="h-9 rounded-xl border border-border bg-background px-2 text-sm" />
          <input value={faceCur} onChange={(e) => setFaceCur(e.target.value)} placeholder="Face currency (USD)" maxLength={3} className="h-9 rounded-xl border border-border bg-background px-2 text-sm uppercase" />
          <textarea value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="Redemption instructions" rows={3} className="rounded-xl border border-border bg-background px-2 py-1.5 text-sm sm:col-span-3" />
          <div className="flex items-center gap-2 sm:col-span-3">
            <Btn busy={busy} onClick={() => void save()}>
              <Save className="h-3.5 w-3.5" /> Save
            </Btn>
            {!p.priceAuto ? (
              <Btn busy={busy} onClick={() => void save(undefined, true)}>
                <RefreshCw className="h-3.5 w-3.5" /> Back to automatic price
              </Btn>
            ) : null}
            <Msg m={msg} />
          </div>
        </div>
      ) : msg ? (
        <Msg m={msg} />
      ) : null}
    </li>
  );
}

export function StoreProductsTab() {
  const { data, error, reload } = useLoad<{ products: Product[] }>("/api/admin/store/products");
  const [q, setQ] = useState("");
  const [onlyOn, setOnlyOn] = useState(false);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-xs text-muted-foreground">Loading…</p>;
  const list = data.products.filter((p) => (!onlyOn || p.enabled) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <Card>
      <h3 className="text-[15px] font-bold">Products</h3>
      <p className="text-[12.5px] text-muted-foreground">Synced products go on sale by themselves at the automatic price (wholesale cost + the supplier&apos;s profit per sale, $1 unless changed), re-priced at every sync. A price typed here replaces it for that product. The member pays the price shown here, checked again on the server.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-background px-2 text-sm" />
        <label className="flex items-center gap-1.5 text-xs font-semibold">
          <input type="checkbox" checked={onlyOn} onChange={(e) => setOnlyOn(e.target.checked)} /> On sale only
        </label>
      </div>
      {data.products.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No products yet — use Sync catalogue on the Supplier finance tab once a supplier has keys.</p> : null}
      <ul className="mt-2">
        {list.slice(0, 300).map((p) => (
          <ProductRow key={p.id} p={p} onSaved={() => void reload()} />
        ))}
      </ul>
      {list.length > 300 ? <p className="pt-2 text-xs text-muted-foreground">Showing 300 of {list.length} — search to narrow.</p> : null}
    </Card>
  );
}

/* ═══════════════════════════════ Orders ═══════════════════════════════ */

interface AdminOrder {
  id: string;
  reference: string;
  userId: string;
  productName: string;
  supplierId: string;
  priceCents: number;
  status: string;
  supplierOrderId: string | null;
  supplierStatus: string | null;
  costMinor: number | null;
  costCurrency: string | null;
  costUsdCents: number | null;
  attempts: number;
  lastError: string | null;
  failureReason: string | null;
  createdAt: string;
}

const STATUS_FILTERS = ["", "review", "uncertain", "processing", "delivered", "failed", "refunded"];

export function StoreOrdersTab() {
  const [status, setStatus] = useState("");
  const { data, error, reload } = useLoad<{ orders: AdminOrder[] }>(`/api/admin/store/orders${status ? `?status=${status}` : ""}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const act = async (o: AdminOrder, action: "recheck" | "release" | "refund" | "reveal") => {
    let note: string | undefined;
    if (action === "release" || action === "refund") {
      const n = window.prompt(action === "refund" ? "Reason for refunding a DELIVERED code (the member keeps the code)" : "Reason — confirm at the supplier that nothing was delivered");
      if (!n?.trim()) return;
      note = n.trim();
    }
    setBusy(o.id + action);
    setMsg(null);
    try {
      const r = await api<{ status?: string; code?: string; pin?: string | null }>("/api/admin/store/orders", json("POST", { id: o.id, action, note }));
      if (action === "reveal" && r.code) setRevealed((m) => ({ ...m, [o.id]: r.pin ? `${r.code} · PIN ${r.pin}` : r.code! }));
      else setMsg({ ok: true, text: `${o.reference}: ${r.status ?? "done"}` });
      void reload();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed." });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-bold">Orders</h3>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="ml-auto h-9 rounded-xl border border-border bg-background px-2 text-sm">
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {s || "All"}
            </option>
          ))}
        </select>
        <Btn onClick={() => void reload()}>
          <RefreshCw className="h-3.5 w-3.5" />
        </Btn>
      </div>
      <p className="mt-1 text-[12.5px] text-muted-foreground">Revealing a code is logged against your account. Release returns the coins for an order that was never delivered; Refund returns them for a delivered one.</p>
      <Msg m={msg} />
      {error ? <p className="text-sm text-red-600">{error}</p> : !data ? <p className="text-xs text-muted-foreground">Loading…</p> : data.orders.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No orders.</p> : null}
      <ul className="mt-2">
        {(data?.orders ?? []).map((o) => (
          <li key={o.id} className="border-t border-border py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{o.productName}</span>
                <span className="text-muted-foreground">
                  {when(o.createdAt)} · {o.reference} · {o.supplierId}
                  {o.supplierOrderId ? ` #${o.supplierOrderId}` : ""} · {usd(o.priceCents)}
                  {o.costMinor != null ? ` · cost ${money(o.costMinor, o.costCurrency)}${o.costUsdCents != null ? ` (${usd(o.costUsdCents)})` : ""}` : ""}
                </span>
                {o.lastError || o.failureReason ? <span className="block text-amber-700">{o.failureReason ?? o.lastError}</span> : null}
                {revealed[o.id] ? <span className="mt-1 block select-all font-mono text-sm font-bold">{revealed[o.id]}</span> : null}
              </span>
              <span className={cn("rounded-full px-2 py-0.5 font-semibold", o.status === "delivered" ? "bg-emerald-100 text-emerald-800" : o.status === "review" ? "bg-red-100 text-red-800" : o.status === "failed" || o.status === "refunded" ? "bg-zinc-100 text-zinc-700" : "bg-amber-100 text-amber-800")}>{o.status}</span>
              {["processing", "uncertain", "review"].includes(o.status) ? (
                <Btn busy={busy === o.id + "recheck"} onClick={() => void act(o, "recheck")}>
                  <RefreshCw className="h-3.5 w-3.5" /> Check supplier
                </Btn>
              ) : null}
              {["processing", "uncertain", "review"].includes(o.status) ? (
                <Btn busy={busy === o.id + "release"} onClick={() => void act(o, "release")}>
                  <AlertTriangle className="h-3.5 w-3.5" /> Release
                </Btn>
              ) : null}
              {o.status === "delivered" ? (
                <>
                  <Btn busy={busy === o.id + "reveal"} onClick={() => void act(o, "reveal")}>
                    <ShieldCheck className="h-3.5 w-3.5" /> Reveal
                  </Btn>
                  <Btn busy={busy === o.id + "refund"} onClick={() => void act(o, "refund")}>
                    Refund
                  </Btn>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ═══════════════════════════════ Financial overview ═══════════════════════════════ */

interface Overview {
  bachs: { configured: boolean; balances: { currency: string; availableMinor: number; pendingMinor: number; reserveMinor: number; at: string }[]; error: string | null; live: boolean };
  wallet: { liabilitiesCents: number; pendingCents: number; wallets: number };
  deposits: { provider: string; currency: string; count: number; creditedCents: number; paidMinor: number; last30Cents: number }[];
  store: { deliveredCount: number; grossSalesCents: number; supplierCostUsdCents: number; costUnknownCount: number; reservedCount: number; reservedCents: number; refundedCount: number; refundedCents: number; reviewCount: number };
  marketplace: { grossProfitCents: number; netContributionCents: number; note: string };
  suppliers: Supplier[];
  at: string;
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-muted/50 p-3">
      <p className="text-[11px] font-semibold text-muted-foreground">{label}</p>
      <p className="text-base font-bold">{value}</p>
      {sub ? <p className="text-[11px] text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export function FinanceOverviewTab() {
  const [refresh, setRefresh] = useState(0);
  const { data, error, reload } = useLoad<Overview>(`/api/admin/store/overview${refresh ? "?refresh=bachs" : ""}${refresh ? `&n=${refresh}` : ""}`);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-xs text-muted-foreground">Loading…</p>;
  const b = (cur: string) => data.bachs.balances.find((x) => x.currency === cur);
  const ngn = b("NGN");
  const usdB = b("USD");
  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[15px] font-bold">Bachs merchant balances</h3>
          <Btn className="ml-auto" disabled={!data.bachs.configured} onClick={() => setRefresh((n) => n + 1)}>
            <RefreshCw className="h-3.5 w-3.5" /> Read from Bachs now
          </Btn>
        </div>
        <p className="text-[12.5px] text-muted-foreground">
          {data.bachs.balances.length ? `${data.bachs.live ? "Read live" : "Last reading"} ${ago(data.bachs.balances[0]!.at)} from GET /v1/balances.` : "No reading yet."} NGN settles immediately; USD two days after payment (09:00 UTC). Only available can be paid out.
        </p>
        {data.bachs.error ? <p className="text-xs text-red-600">Bachs: {data.bachs.error}</p> : null}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="NGN pending" value={ngn ? money(ngn.pendingMinor, "NGN") : "—"} />
          <Stat label="NGN available" value={ngn ? money(ngn.availableMinor, "NGN") : "—"} />
          <Stat label="USD pending" value={usdB ? usd(usdB.pendingMinor) : "—"} />
          <Stat label="USD available" value={usdB ? usd(usdB.availableMinor) : "—"} />
        </div>
        <h4 className="mt-4 text-xs font-bold text-muted-foreground">Collections credited to wallets (our records)</h4>
        <ul className="mt-1 text-xs">
          {data.deposits.length === 0 ? <li className="text-muted-foreground">None yet.</li> : null}
          {data.deposits.map((d) => (
            <li key={d.provider + d.currency} className="flex justify-between border-t border-border py-1.5">
              <span>
                {d.provider} · {d.currency} · {d.count} deposits
              </span>
              <span className="font-semibold">
                {money(d.paidMinor, d.currency)} paid → {usd(d.creditedCents)} credited · {usd(d.last30Cents)} in 30 days
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-muted-foreground">Payouts and the settlement history have no documented Bachs list endpoint — see them in the Bachs dashboard.</p>
      </Card>

      <Card>
        <h3 className="text-[15px] font-bold">Customer wallets (what FrenzSave owes members)</h3>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Total liabilities" value={usd(data.wallet.liabilitiesCents)} sub={`${data.wallet.wallets} wallets`} />
          <Stat label="Deposits not yet spendable" value={usd(data.wallet.pendingCents)} />
          <Stat label="Outstanding reservations" value={usd(data.store.reservedCents)} sub={`${data.store.reservedCount} orders${data.store.reviewCount ? `, ${data.store.reviewCount} in review` : ""}`} />
          <Stat label="Store refunds" value={usd(data.store.refundedCents)} sub={`${data.store.refundedCount} orders`} />
        </div>
      </Card>

      <Card>
        <h3 className="text-[15px] font-bold">Suppliers</h3>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {data.suppliers.map((s) => (
            <Stat key={s.id} label={`${s.name} prepaid`} value={s.balance ? money(s.balance.minor, s.balance.currency) : "Not read"} sub={`${s.balance ? `supplier API, ${ago(s.balance.at)}` : ""} · ${s.purchases.count} purchases · ${money(s.purchases.costMinor, s.purchases.costCurrency ?? s.currency)} wholesale · ${money(s.fundings.verifiedMinor, s.fundings.currency ?? s.currency)} verified funding`} />
          ))}
        </div>
      </Card>

      <Card>
        <h3 className="text-[15px] font-bold">Marketplace</h3>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="Gross sales" value={usd(data.store.grossSalesCents)} sub={`${data.store.deliveredCount} codes delivered`} />
          <Stat label="Supplier costs" value={usd(data.store.supplierCostUsdCents)} />
          <Stat label="Gross profit" value={usd(data.marketplace.grossProfitCents)} />
          <Stat label="FX costs" value="Not recorded" />
          <Stat label="Payment fees" value="Not recorded" />
          <Stat label="Net contribution" value={usd(data.marketplace.netContributionCents)} />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">{data.marketplace.note}</p>
        <Btn className="mt-2" onClick={() => void reload()}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Btn>
      </Card>
    </div>
  );
}
