"use client";

import { useState } from "react";

import { COIN_DEDUCTION_CATEGORIES, COIN_DEDUCTION_LABEL, isCoinDeductionCategory, type CoinDeductionCategory } from "@/lib/coin/admin-deductions";

import { postMoney, useAdminRead, useReplayKey } from "./coin-admin-data";
import { BTN, Card, Empty, Field, INPUT, Message, usd, when } from "./coin-admin-ui";

type SensitiveFetch = (input: RequestInfo, init?: RequestInit) => Promise<Response>;
type Lookup = {
  recipient: { name: string; handle: string | null; balanceCents: number; availableCents: number } | null;
  recent: { id: string; user_id: string; amount_cents: number; category: string; reason: string; created_at: string }[];
};

/**
 * Admin → Frenz Coin → Deduct from a wallet (0324), the twin of Fund a wallet and behind the same locks: the dashboard is
 * unlocked, the account password is fresh (sensitiveFetch prompts), and the admin's PIN is typed for THIS deduction. The
 * wallet's owner and what it holds are shown first. One replay key per intended deduction, so a retry never takes twice.
 * Caps: $1,000 per deduction, $5,000 per admin in 24 hours.
 */
export function CoinDeduct({ sensitiveFetch }: { sensitiveFetch: SensitiveFetch }) {
  const [account, setAccount] = useState("");
  const [dollars, setDollars] = useState("");
  const [category, setCategory] = useState<CoinDeductionCategory>("fraud");
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const keyFor = useReplayKey();
  const valid = /^[0-9]{10}$/.test(account);
  const look = useAdminRead<Lookup>(`/api/admin/wallet/coin-deduct${valid ? `?account=${account}` : ""}`);
  const cents = Math.round(Number(dollars) * 100);
  const recipient = valid ? look.data?.recipient : null;

  const send = async () => {
    if (busy) return;
    if (!recipient) return setMsg({ kind: "error", text: "Enter a 10-digit wallet number that belongs to a member." });
    if (!Number.isSafeInteger(cents) || cents <= 0 || cents > 100_000) return setMsg({ kind: "error", text: "The amount is $0.01 to $1,000." });
    if (cents > recipient.availableCents) return setMsg({ kind: "error", text: `That wallet only has ${usd(recipient.availableCents)} available.` });
    if (reason.trim().length < 5) return setMsg({ kind: "error", text: "Give a reason (5+ characters). It is kept in the audit log." });
    if (!/^[0-9]{6}$/.test(pin)) return setMsg({ kind: "error", text: "Enter your 6-digit admin PIN." });
    if (!window.confirm(`Take ${usd(cents)} in Frenz Coins from ${recipient.name}? This can't be undone here.`)) return;
    setBusy(true);
    setMsg(null);
    const idempotencyKey = keyFor(`deduct:${account}:${cents}:${category}:${reason.trim()}`);
    const r = await postMoney<{ ok: true; duplicate: boolean }>(sensitiveFetch, "/api/admin/wallet/coin-deduct", { accountNumber: account, amountCents: cents, category, reason: reason.trim(), pin, idempotencyKey });
    setBusy(false);
    setPin("");
    if (!r.ok) return setMsg({ kind: "error", text: r.error });
    setMsg({ kind: "ok", text: r.data.duplicate ? "Already done: this is the same deduction. Nothing was taken twice." : `${usd(cents)} deducted from ${recipient.name}.` });
    setDollars("");
    setReason("");
    void look.reload();
  };

  return (
    <div className="space-y-5">
      <Card title="Deduct from a wallet">
        <p className="mb-3 text-xs text-muted-foreground">Takes available Frenz Coins from a member&apos;s wallet. Coins pending or on hold can&apos;t be taken. Needs your admin PIN every time. Up to $1,000 per deduction and $5,000 per admin in 24 hours. Every deduction is permanent in the ledger and the audit log. The member sees &quot;Balance correction&quot; in their history, never your reason.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field htmlFor="deduct-acct" label="Wallet number" hint={valid ? (look.loading ? "Looking it up…" : recipient ? `${recipient.name}${recipient.handle ? ` · @${recipient.handle}` : ""} · ${usd(recipient.availableCents)} available of ${usd(recipient.balanceCents)}` : "No wallet has this number.") : "10 digits"}>
            <input id="deduct-acct" inputMode="numeric" className={`${INPUT} font-mono`} value={account} onChange={(e) => setAccount(e.target.value.replace(/\D/g, "").slice(0, 10))} />
          </Field>
          <Field htmlFor="deduct-amt" label="Amount (USD)">
            <input id="deduct-amt" inputMode="decimal" className={INPUT} placeholder="0.00" value={dollars} onChange={(e) => setDollars(e.target.value.replace(/[^0-9.]/g, ""))} />
          </Field>
          <Field htmlFor="deduct-cat" label="Category">
            <select id="deduct-cat" className={INPUT} value={category} onChange={(e) => { if (isCoinDeductionCategory(e.target.value)) setCategory(e.target.value); }}>
              {COIN_DEDUCTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>{COIN_DEDUCTION_LABEL[c]}</option>
              ))}
            </select>
          </Field>
          <Field htmlFor="deduct-why" label="Reason">
            <input id="deduct-why" className={INPUT} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field htmlFor="deduct-pin" label="Your admin PIN">
            <input id="deduct-pin" type="password" inputMode="numeric" autoComplete="off" className={`${INPUT} tracking-[0.4em]`} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          </Field>
        </div>
        {msg ? <div className="mt-3"><Message kind={msg.kind}>{msg.text}</Message></div> : null}
        <button type="button" onClick={() => void send()} disabled={busy} className={`${BTN} mt-4 bg-foreground text-background`}>
          {busy ? "Deducting…" : "Deduct from wallet"}
        </button>
      </Card>
      <Card title="Recent deductions">
        {look.data?.recent.length ? (
          <ul className="divide-y divide-border text-sm">
            {look.data.recent.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">{isCoinDeductionCategory(d.category) ? COIN_DEDUCTION_LABEL[d.category] : d.category}: {d.reason}</span>
                <span className="shrink-0 tabular-nums">{usd(d.amount_cents)} · {when(d.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No manual deductions yet.</Empty>
        )}
      </Card>
    </div>
  );
}
