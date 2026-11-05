"use client";

import { useEffect, useRef, useState } from "react";

import { type CryptoDeposit, walletApi } from "./api";
import { fc } from "./money";
import { CheckCircleIcon, CheckIcon, ClockIcon, CopyIcon } from "./wallet-icons";
import { DetailList, Notice, PillButton, SectionTitle, SessionExpired } from "./wallet-ui";

/**
 * A Frenz Coin deposit in a stablecoin (0319), after it opened: what to send, where, on which network, and the field for
 * the transaction hash. Then the state the server reports: waiting for an admin, credited (on the deposit hold), not
 * credited (with the admin's reason) or expired. Nothing on this screen moves money — an admin checks the transaction on
 * the chain and approves it; the wallet then shows the coins like any deposit.
 */
export function CryptoDepositPanel({ deposit: initial, onDone }: { deposit: CryptoDeposit; onDone?: () => void }) {
  const [deposit, setDeposit] = useState(initial);
  const [tx, setTx] = useState(initial.txHash ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; expired: boolean } | null>(null);

  // while an admin checks it, ask now and then (visible tab only) so the screen moves on its own
  useEffect(() => {
    if (deposit.status !== "submitted") return;
    const ctl = new AbortController();
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await walletApi.myCryptoDeposit(ctl.signal);
      if (r.ok && r.data.deposit?.reference === deposit.reference) setDeposit(r.data.deposit);
    };
    const id = window.setInterval(() => void tick(), 30_000);
    return () => {
      ctl.abort();
      window.clearInterval(id);
    };
  }, [deposit.reference, deposit.status]);

  const submit = async () => {
    if (busy || !tx.trim()) return;
    setBusy(true);
    setError(null);
    const r = await walletApi.submitCryptoTx(deposit.reference, tx.trim());
    setBusy(false);
    if (!r.ok) return setError({ msg: r.error, expired: r.session === "expired" });
    setDeposit(r.data.deposit);
  };

  const open = deposit.status === "awaiting_payment";
  return (
    <>
      <StatusCard deposit={deposit} />

      {open || deposit.status === "submitted" ? (
        <>
          <SectionTitle>Send to</SectionTitle>
          <div className="mx-4 flex flex-col gap-2.5">
            <CopyRow label="Network" value={deposit.networkName} copyable={false} />
            <CopyRow label={`${deposit.asset} address`} value={deposit.address} mono />
            <CopyRow label="Amount" value={deposit.sendText} copyValue={(deposit.amountCents / 100).toFixed(2)} />
          </div>
          <Notice tone="warn" title={`Only ${deposit.asset} on ${deposit.networkName}`} className="mt-3">
            Coins sent on any other network, or any other coin, can&apos;t be recovered. If your exchange takes a withdrawal fee, add it so that exactly {deposit.sendText} arrives — what arrives is what we credit.
          </Notice>
        </>
      ) : null}

      {open || deposit.status === "submitted" ? (
        <>
          <SectionTitle>Your transaction</SectionTitle>
          <div className="mx-4">
            <label htmlFor="crypto-tx" className="block text-[13px] font-semibold text-frenz-muted">
              Transaction hash (TxID)
            </label>
            <input
              id="crypto-tx"
              value={tx}
              onChange={(e) => setTx(e.target.value)}
              placeholder="Paste it from your exchange or wallet"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              className="mt-1.5 h-12 w-full rounded-2xl border border-frenz-line bg-frenz-card px-3.5 font-mono text-[13px] text-frenz-ink outline-none focus-visible:ring-2 focus-visible:ring-frenz-blue"
            />
            <p className="mt-1.5 text-xs text-frenz-muted">
              {open ? `Send it, then paste the transaction hash here before ${new Date(deposit.expiresAt).toLocaleString()}.` : "You can correct it until we've checked it."}
            </p>
          </div>
          {error ? <div className="mt-3">{error.expired ? <SessionExpired next="/wallet/deposit" /> : <Notice tone="error">{error.msg}</Notice>}</div> : null}
          <div className="mx-4 mt-4">
            <PillButton onClick={() => void submit()} disabled={busy || !tx.trim() || tx.trim() === deposit.txHash} aria-busy={busy}>
              {busy ? "Saving…" : deposit.status === "submitted" ? "Update transaction" : "I've sent it — submit"}
            </PillButton>
          </div>
        </>
      ) : null}

      {deposit.status === "approved" || deposit.status === "rejected" || deposit.status === "expired" ? (
        <div className="mx-4 mt-5">
          <PillButton tone="outline" onClick={onDone}>
            New deposit
          </PillButton>
        </div>
      ) : null}
    </>
  );
}

function StatusCard({ deposit }: { deposit: CryptoDeposit }) {
  const rows: [string, string][] = [
    ["You get", fc(deposit.creditedCents ?? deposit.amountCents)],
    ["Rate", `1 ${deposit.asset} = 1 FC`],
    ["Deposit fee", "None"],
  ];
  if (deposit.status === "awaiting_payment")
    return (
      <>
        <Notice tone="info" title={`Send exactly ${deposit.sendText}`} className="mt-4">
          From any exchange or wallet, on {deposit.networkName}. We credit it once our team has checked the transaction on the network.
        </Notice>
        <DetailList rows={rows} className="mt-3" />
      </>
    );
  if (deposit.status === "submitted")
    return (
      <>
        <Notice tone="info" title="We're checking your transaction" className="mt-4">
          <span className="inline-flex items-center gap-1.5">
            <ClockIcon size={14} /> Our team is confirming it on {deposit.networkName}. You&apos;ll get a notification when it&apos;s credited.
          </span>
        </Notice>
        <DetailList rows={rows} className="mt-3" />
      </>
    );
  if (deposit.status === "approved")
    return (
      <Notice tone="success" title={`${fc(deposit.creditedCents ?? deposit.amountCents)} credited`} className="mt-4">
        <span className="inline-flex items-center gap-1.5">
          <CheckCircleIcon size={14} /> Your crypto deposit was confirmed and added to your wallet, on the usual deposit hold.
        </span>
      </Notice>
    );
  if (deposit.status === "rejected")
    return (
      <Notice tone="error" title="This deposit wasn't credited" className="mt-4">
        {deposit.rejectReason ?? "We couldn't verify the transaction."} If you think this is wrong, contact support with your transaction hash.
      </Notice>
    );
  return (
    <Notice tone="warn" title="This deposit expired" className="mt-4">
      No transaction was added in time. If you already sent the coins, contact support with the transaction hash.
    </Notice>
  );
}

function CopyRow({ label, value, copyValue, mono, copyable = true }: { label: string; value: string; copyValue?: string; mono?: boolean; copyable?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyValue ?? value);
      setCopied(true);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* the text stays selectable */
    }
  };
  return (
    <div className="flex items-center gap-3 rounded-[18px] border border-frenz-line bg-frenz-card px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-frenz-muted">{label}</p>
        <p className={mono ? "break-all font-mono text-[13px] text-frenz-ink" : "text-[15px] font-bold text-frenz-ink"}>{value}</p>
      </div>
      {copyable ? (
        <button type="button" onClick={() => void copy()} aria-label={`Copy ${label.toLowerCase()}`} className="flex h-10 shrink-0 items-center gap-1 rounded-full bg-frenz-fill px-3 text-xs font-bold text-frenz-ink outline-none transition active:scale-95 focus-visible:ring-2 focus-visible:ring-frenz-blue">
          {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          {copied ? "Copied" : "Copy"}
        </button>
      ) : null}
    </div>
  );
}
