"use client";

import { useState } from "react";

import { postMoney, useAdminRead } from "./coin-admin-data";
import { Badge, BTN, Card, Empty, INPUT, Message, naira, usd, when } from "./coin-admin-ui";

type SensitiveFetch = (input: RequestInfo, init?: RequestInit) => Promise<Response>;

interface Account {
  accountNumber: string;
  accountName: string;
  bankName: string;
}
interface Deposit {
  charge_id: string;
  amount_minor: number;
  currency: string;
  settlement_minor: number | null;
  fee_minor: number | null;
  sender_name: string | null;
  sender_bank: string | null;
  sender_account: string | null;
  narration: string | null;
  session_id: string | null;
  received_at: string;
  status: "unmatched" | "credited" | "rejected";
  review_reason: string | null;
  match_method: string | null;
  amount_cents: number | null;
  note: string | null;
}

const FILTERS = [
  { id: "unmatched", label: "Waiting for review" },
  { id: "credited", label: "Credited" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
] as const;
const TONE = { unmatched: "amber", credited: "green", rejected: "rose" } as const;
const METHOD: Record<string, string> = { known_sender: "known account", narration: "wallet number", admin: "admin" };

const money = (minor: number, currency: string) => (currency === "NGN" ? naira(minor) : `${currency} ${(minor / 100).toFixed(2)}`);

/**
 * Admin → Frenz Coin → Bank transfers (0357). The Frenz Bachs virtual account, and every naira transfer into it. A
 * transfer is credited by itself when it came from a bank account the member has paid from before, or its narration
 * holds exactly one wallet number. The rest wait here with the reason: credit one to a member by wallet number (at
 * today's rate, on the deposit hold), or reject it (Bachs can't refund a deposit through the API: support returns it).
 */
export function CoinBankTransfers({ sensitiveFetch }: { sensitiveFetch: SensitiveFetch }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("unmatched");
  const read = useAdminRead<{ account: Account | null; waiting: number; deposits: Deposit[] }>(`/api/admin/wallet/bank-transfers?status=${filter}`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const account = read.data?.account ?? null;

  const fetchAccount = async () => {
    setBusy(true);
    setMsg(null);
    const r = await postMoney<{ account: Account }>(sensitiveFetch, "/api/admin/wallet/bank-transfers", { action: "account" });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error });
    setMsg({ kind: "ok", text: `Got it: ${r.data.account.accountNumber} at ${r.data.account.bankName}.` });
    void read.reload();
  };

  return (
    <div className="space-y-5">
      <Card title="Frenz bank account (Bachs virtual account)" action={<button type="button" className={`${BTN} border border-border`} onClick={() => void fetchAccount()} disabled={busy}>{busy ? "Asking Bachs…" : account ? "Check with Bachs" : "Get the number from Bachs"}</button>}>
        {account ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">Account number</dt><dd className="font-mono text-base font-semibold">{account.accountNumber}</dd></div>
            <div><dt className="text-muted-foreground">Bank</dt><dd className="font-semibold">{account.bankName}</dd></div>
            <div><dt className="text-muted-foreground">Account name</dt><dd className="font-semibold">{account.accountName}</dd></div>
          </dl>
        ) : (
          <Empty>No number yet. Bachs creates one per Nigerian account once the virtual accounts capability is on, and the API key needs virtual_accounts:read and virtual_accounts:write.</Empty>
        )}
        <p className="mt-3 text-xs text-muted-foreground">Members transfer naira here with their 10-digit wallet number in the narration. Bachs takes 1 % (at most ₦300); the rest is converted at the checkout naira rate and goes on the deposit hold. Deposits over ₦5,000,000 always wait here: Bachs may hold them for its own review.</p>
        {msg ? <div className="mt-3"><Message kind={msg.kind}>{msg.text}</Message></div> : null}
      </Card>

      <Card title={`Transfers${read.data ? ` · ${read.data.waiting} waiting` : ""}`} action={<button type="button" className={`${BTN} border border-border`} onClick={() => void read.reload()} disabled={read.loading || read.refreshing}>{read.refreshing ? "Refreshing…" : "Refresh"}</button>}>
        <div className="mb-3 flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={`${BTN} ${filter === f.id ? "bg-foreground text-background" : "border border-border"}`}>
              {f.label}
            </button>
          ))}
        </div>
        {read.error ? <Message kind="error">{read.error}</Message> : null}
        {read.loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !read.data?.deposits.length ? (
          <Empty>Nothing here.</Empty>
        ) : (
          <ul className="space-y-3">
            {read.data.deposits.map((d) => (
              <DepositItem key={d.charge_id} d={d} sensitiveFetch={sensitiveFetch} onDone={() => void read.reload()} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function DepositItem({ d, sensitiveFetch, onDone }: { d: Deposit; sensitiveFetch: SensitiveFetch; onDone: () => void }) {
  const [mode, setMode] = useState<"idle" | "credit" | "reject">("idle");
  const [wallet, setWallet] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const act = async () => {
    if (busy || mode === "idle") return;
    setBusy(true);
    setMsg(null);
    const body = mode === "credit" ? { action: "credit", chargeId: d.charge_id, walletNumber: wallet.replace(/\D/g, ""), note } : { action: "reject", chargeId: d.charge_id, note };
    const r = await postMoney<{ amountCents?: number }>(sensitiveFetch, "/api/admin/wallet/bank-transfers", body);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.error });
    setMsg({ kind: "ok", text: mode === "credit" ? `Credited ${usd(r.data.amountCents ?? 0)} (on the deposit hold).` : "Rejected. Ask Bachs support to return it, with the session id." });
    setMode("idle");
    onDone();
  };

  return (
    <li className="rounded-2xl border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {money(d.amount_minor, d.currency)}
          {d.settlement_minor !== null && d.settlement_minor !== d.amount_minor ? <span className="font-normal text-muted-foreground"> · {money(d.settlement_minor, d.currency)} after fee</span> : null}
          {d.amount_cents !== null ? <span className="font-normal text-muted-foreground"> · {usd(d.amount_cents)} credited</span> : null}
        </p>
        <Badge tone={TONE[d.status]}>{FILTERS.find((f) => f.id === d.status)?.label ?? d.status}</Badge>
      </div>
      <p className="mt-1 text-muted-foreground">
        {[d.sender_name ?? "Unknown sender", d.sender_bank, d.sender_account].filter(Boolean).join(" · ")} · {when(d.received_at)}
      </p>
      <p className="mt-1 text-xs">Narration: {d.narration ? <span className="font-mono">{d.narration}</span> : <span className="text-muted-foreground">none</span>}</p>
      {d.session_id ? <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">Session {d.session_id} · {d.charge_id}</p> : <p className="mt-1 font-mono text-[11px] text-muted-foreground">{d.charge_id}</p>}
      {d.review_reason ? <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{d.review_reason}</p> : null}
      {d.match_method ? <p className="mt-1 text-xs text-muted-foreground">Matched by {METHOD[d.match_method] ?? d.match_method}{d.note ? ` — ${d.note}` : ""}</p> : null}

      {d.status !== "credited" ? (
        <div className="mt-3 space-y-2">
          {mode === "idle" ? (
            <div className="flex gap-2">
              <button type="button" className={`${BTN} bg-foreground text-background`} onClick={() => setMode("credit")}>Credit to a member</button>
              {d.status === "unmatched" ? <button type="button" className={`${BTN} border border-border`} onClick={() => setMode("reject")}>Reject</button> : null}
            </div>
          ) : (
            <>
              {mode === "credit" ? <input aria-label="Member's wallet number" className={INPUT} inputMode="numeric" placeholder="Member's 10-digit wallet number" value={wallet} onChange={(e) => setWallet(e.target.value)} /> : null}
              <input aria-label="Reason" className={INPUT} placeholder={mode === "credit" ? "How you know it's theirs (e.g. receipt sent to support)" : "Why (e.g. sent by mistake, returned by Bachs)"} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex gap-2">
                <button type="button" className={`${BTN} bg-foreground text-background`} disabled={busy} onClick={() => void act()}>{busy ? "Saving…" : mode === "credit" ? "Credit" : "Reject"}</button>
                <button type="button" className={`${BTN} border border-border`} disabled={busy} onClick={() => setMode("idle")}>Cancel</button>
              </div>
            </>
          )}
        </div>
      ) : null}
      {msg ? <div className="mt-2"><Message kind={msg.kind}>{msg.text}</Message></div> : null}
    </li>
  );
}
