"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import type { FrenzCoinConfig } from "@/lib/coin/config";
import { CRYPTO_RAILS, explorerAddressUrl, isValidCryptoAddress, type CoinCryptoConfig } from "@/lib/crypto/rails";

import { postMoney, useAdminRead } from "./coin-admin-data";
import { Badge, BTN, Card, Empty, Field, INPUT, Message, Toggle, usd, when } from "./coin-admin-ui";

type SensitiveFetch = (input: RequestInfo, init?: RequestInit) => Promise<Response>;

/**
 * Admin → Frenz Coin → Crypto (0319; owner, 2026-11-03). Two parts:
 *  1. Settings — the stablecoin networks members may deposit on / withdraw to, and OUR receiving address on each. Saved
 *     through the audited money-settings path (POST /api/admin/landing { frenzCoin: { crypto } }): a fresh password,
 *     an audit row, a version bump. An address is checked for its chain here and again on the server.
 *  2. Deposits to check — members' transactions, each with its explorer link. Approve credits it through the normal
 *     deposit (on the deposit hold); "received a different amount" credits what arrived, with a note; reject tells the
 *     member the reason. A fresh password for each decision; the database decides once.
 */
export function CoinCrypto({ config, sensitiveFetch }: { config: FrenzCoinConfig; sensitiveFetch: SensitiveFetch }) {
  return (
    <div className="space-y-5">
      <CryptoSettings config={config} sensitiveFetch={sensitiveFetch} />
      <CryptoQueue sensitiveFetch={sensitiveFetch} />
    </div>
  );
}

function CryptoSettings({ config, sensitiveFetch }: { config: FrenzCoinConfig; sensitiveFetch: SensitiveFetch }) {
  const router = useRouter();
  const [base, setBase] = useState<CoinCryptoConfig>(config.crypto);
  const [form, setForm] = useState<CoinCryptoConfig>(config.crypto);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const problems = useMemo(
    () =>
      Object.fromEntries(
        CRYPTO_RAILS.flatMap((r) => {
          const s = form.rails[r.id]!;
          if (s.address && !isValidCryptoAddress(r.chain, s.address)) return [[r.id, `Not a valid ${r.networkName} address.`]];
          if (s.deposits && !s.address) return [[r.id, "Add the address before switching deposits on."]];
          return [];
        }),
      ) as Record<string, string>,
    [form],
  );
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  const anyDeposit = CRYPTO_RAILS.some((r) => form.rails[r.id]!.deposits);
  const anyWithdrawal = CRYPTO_RAILS.some((r) => form.rails[r.id]!.withdrawals);
  const setRail = (id: string, patch: Partial<CoinCryptoConfig["rails"][string]>) => {
    setMsg(null);
    setForm((f) => ({ ...f, rails: { ...f.rails, [id]: { ...f.rails[id]!, ...patch } } }));
  };

  const save = async () => {
    if (busy || !dirty || Object.keys(problems).length) return;
    setBusy(true);
    setMsg(null);
    const r = await postMoney<{ ok?: boolean }>(sensitiveFetch, "/api/admin/landing", { frenzCoin: { crypto: { deposits: form.deposits, withdrawals: form.withdrawals, expiryHours: form.expiryHours, rails: Object.fromEntries(CRYPTO_RAILS.map((x) => [x.id, { address: form.rails[x.id]!.address.trim(), deposits: form.rails[x.id]!.deposits, withdrawals: form.rails[x.id]!.withdrawals }])) } } });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error });
    setBase(form);
    setMsg({ kind: "ok", text: "Saved. Recorded in the audit log; the coin settings version went up." });
    router.refresh();
  };

  return (
    <Card title="Crypto (stablecoins)">
      <p className="mb-4 text-sm text-muted-foreground">
        Members anywhere can fund their wallet with USDT or USDC, and withdraw to a stablecoin address. 1 USDT / USDC = 1 FC. Every deposit is checked by an admin on the network before it&apos;s credited; every withdrawal is sent by hand. Use addresses from a wallet or exchange you control, and double-check each one — coins sent to a wrong address can&apos;t be recovered.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Toggle id="cx-deposits" label="Crypto deposits on" checked={form.deposits} onChange={(v) => setForm((f) => ({ ...f, deposits: v }))} hint={form.deposits && !anyDeposit ? "No network is switched on below yet." : "Also needs Frenz Coin and deposits on."} />
        <Toggle id="cx-withdrawals" label="Crypto withdrawals on" checked={form.withdrawals} onChange={(v) => setForm((f) => ({ ...f, withdrawals: v }))} hint={form.withdrawals && !anyWithdrawal ? "No network is switched on below yet." : "Also needs Frenz Coin and withdrawals on."} />
        <Field htmlFor="cx-expiry" label="Time to send (hours)" hint="An unpaid deposit closes after this. 1–168.">
          <input id="cx-expiry" inputMode="numeric" className={INPUT} value={String(form.expiryHours)} onChange={(e) => setForm((f) => ({ ...f, expiryHours: Math.min(168, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) }))} />
        </Field>
      </div>
      <div className="mt-5 space-y-3">
        {CRYPTO_RAILS.map((r) => {
          const s = form.rails[r.id]!;
          return (
            <div key={r.id} className="rounded-2xl border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">{r.label}</p>
                <div className="flex flex-wrap gap-4">
                  <Toggle id={`cx-${r.id}-dep`} label="Deposits" checked={s.deposits} onChange={(v) => setRail(r.id, { deposits: v })} />
                  <Toggle id={`cx-${r.id}-wd`} label="Withdrawals" checked={s.withdrawals} onChange={(v) => setRail(r.id, { withdrawals: v })} />
                </div>
              </div>
              <div className="mt-2">
                <Field htmlFor={`cx-${r.id}-addr`} label="Our receiving address" error={problems[r.id]} hint={s.address && !problems[r.id] ? "Members send here." : "Only needed for deposits."}>
                  <input id={`cx-${r.id}-addr`} className={`${INPUT} font-mono`} spellCheck={false} autoComplete="off" value={s.address} onChange={(e) => setRail(r.id, { address: e.target.value.trim() })} placeholder={r.chain === "TRON" ? "T…" : r.chain === "SOL" ? "Solana address" : "0x…"} />
                </Field>
                {s.address && !problems[r.id] ? (
                  <a href={explorerAddressUrl(r, s.address)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-semibold text-primary underline">
                    Check this address on the explorer
                  </a>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={`${BTN} bg-foreground text-background`} disabled={busy || !dirty || Object.keys(problems).length > 0} onClick={() => void save()}>
          {busy ? "Saving…" : "Save crypto settings"}
        </button>
        {dirty ? <span className="text-xs text-muted-foreground">Unsaved changes. Saving asks for your password.</span> : null}
      </div>
      {msg ? <div className="mt-3"><Message kind={msg.kind}>{msg.text}</Message></div> : null}
    </Card>
  );
}

type Item = { reference: string; member: string; label: string; networkName: string; asset: string; address: string; amountCents: number; sendText: string; status: string; txHash: string | null; explorerUrl: string | null; createdAt: string; submittedAt: string | null; reviewedAt: string | null; reviewNote: string | null; creditedCents: number | null };
const FILTERS = [
  { id: "submitted", label: "To check" },
  { id: "awaiting_payment", label: "Waiting for payment" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "expired", label: "Expired" },
] as const;
const TONE: Record<string, "amber" | "blue" | "green" | "rose" | "gray"> = { submitted: "amber", awaiting_payment: "blue", approved: "green", rejected: "rose", expired: "gray" };

function CryptoQueue({ sensitiveFetch }: { sensitiveFetch: SensitiveFetch }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("submitted");
  const read = useAdminRead<{ items: Item[] }>(`/api/admin/wallet/crypto-deposits?status=${filter}`);
  const items = read.data?.items ?? [];
  return (
    <Card title="Crypto deposits" action={<button type="button" className={`${BTN} border border-border`} onClick={() => void read.reload()} disabled={read.loading || read.refreshing}>{read.refreshing ? "Refreshing…" : "Refresh"}</button>}>
      <div className="mb-3 flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={`${BTN} ${filter === f.id ? "bg-foreground text-background" : "border border-border"}`}>
            {f.label}
          </button>
        ))}
      </div>
      {read.error ? <Message kind="error">{read.error}</Message> : null}
      {read.loading ? <p className="text-sm text-muted-foreground">Loading…</p> : !items.length ? <Empty>Nothing here.</Empty> : (
        <ul className="space-y-3">
          {items.map((it) => (
            <QueueItem key={it.reference} item={it} sensitiveFetch={sensitiveFetch} onDone={() => void read.reload()} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function QueueItem({ item, sensitiveFetch, onDone }: { item: Item; sensitiveFetch: SensitiveFetch; onDone: () => void }) {
  const [mode, setMode] = useState<"idle" | "different" | "reject">("idle");
  const [received, setReceived] = useState((item.amountCents / 100).toFixed(2));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const decide = async (decision: "approve" | "reject") => {
    if (busy) return;
    const creditedCents = mode === "different" ? Math.round(Number(received) * 100) : undefined;
    if (mode === "different" && (!Number.isFinite(creditedCents) || !creditedCents || creditedCents <= 0)) return setMsg({ kind: "error", text: "Enter the amount that arrived." });
    setBusy(true);
    setMsg(null);
    const r = await postMoney<{ status: string; creditedCents: number | null }>(sensitiveFetch, "/api/admin/wallet/crypto-deposits", { reference: item.reference, decision, ...(creditedCents ? { creditedCents } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error });
    setMsg({ kind: "ok", text: r.data.status === "approved" ? `Approved — ${usd(r.data.creditedCents ?? item.amountCents)} credited (on the deposit hold).` : "Rejected. The member was told why." });
    onDone();
  };

  return (
    <li className="rounded-2xl border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {item.sendText} · {item.networkName}
        </p>
        <Badge tone={TONE[item.status] ?? "gray"}>{FILTERS.find((f) => f.id === item.status)?.label ?? item.status}</Badge>
      </div>
      <p className="mt-1 text-muted-foreground">{item.member} · opened {when(item.createdAt)}{item.submittedAt ? ` · submitted ${when(item.submittedAt)}` : ""}</p>
      <p className="mt-1 break-all font-mono text-xs">To: {item.address}</p>
      {item.txHash ? (
        <p className="mt-1 break-all font-mono text-xs">
          Tx: {item.explorerUrl ? <a href={item.explorerUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">{item.txHash}</a> : item.txHash}
        </p>
      ) : null}
      {item.reviewNote ? <p className="mt-1 text-xs text-muted-foreground">Note: {item.reviewNote}</p> : null}
      {item.creditedCents != null ? <p className="mt-1 text-xs">Credited {usd(item.creditedCents)}</p> : null}

      {item.status === "submitted" ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-muted-foreground">Open the transaction: it must be {item.asset} on {item.networkName}, sent TO the address above, confirmed, and the amount must match. Then decide.</p>
          {mode === "different" ? (
            <Field htmlFor={`rx-${item.reference}`} label={`Amount that arrived (${item.asset})`}>
              <input id={`rx-${item.reference}`} inputMode="decimal" className={INPUT} value={received} onChange={(e) => setReceived(e.target.value)} />
            </Field>
          ) : null}
          {mode !== "idle" ? (
            <Field htmlFor={`note-${item.reference}`} label={mode === "reject" ? "Reason (the member sees it)" : "Note (why the amount differs)"}>
              <input id={`note-${item.reference}`} className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {mode === "reject" ? (
              <>
                <button type="button" className={`${BTN} bg-rose-600 text-white`} disabled={busy || note.trim().length < 3} onClick={() => void decide("reject")}>{busy ? "Saving…" : "Reject deposit"}</button>
                <button type="button" className={`${BTN} border border-border`} onClick={() => setMode("idle")} disabled={busy}>Back</button>
              </>
            ) : (
              <>
                <button type="button" className={`${BTN} bg-emerald-600 text-white`} disabled={busy || (mode === "different" && note.trim().length < 3)} onClick={() => void decide("approve")}>
                  {busy ? "Saving…" : mode === "different" ? `Approve ${received || "0"} ${item.asset}` : `Approve ${item.sendText}`}
                </button>
                {mode === "idle" ? <button type="button" className={`${BTN} border border-border`} onClick={() => setMode("different")} disabled={busy}>A different amount arrived</button> : <button type="button" className={`${BTN} border border-border`} onClick={() => setMode("idle")} disabled={busy}>Back</button>}
                {mode === "idle" ? <button type="button" className={`${BTN} border border-border text-rose-700`} onClick={() => setMode("reject")} disabled={busy}>Reject</button> : null}
              </>
            )}
          </div>
        </div>
      ) : null}
      {msg ? <div className="mt-2"><Message kind={msg.kind}>{msg.text}</Message></div> : null}
    </li>
  );
}
