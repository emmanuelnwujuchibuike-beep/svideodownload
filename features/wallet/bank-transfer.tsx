"use client";

import { useEffect, useState } from "react";

import { type BankTransferInfo, walletApi, wasAborted } from "./api";
import { fc, holdLabel } from "./money";
import { DetailList, Notice, SectionTitle } from "./wallet-ui";

/** "₦1,500.00" from kobo. */
const nairaText = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS: Record<BankTransferInfo["recent"][number]["status"], string> = { credited: "Added", unmatched: "Being checked", rejected: "Not added" };

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="font-mono">{value}</span>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        onClick={() =>
          void navigator.clipboard?.writeText(value).then(
            () => (setDone(true), setTimeout(() => setDone(false), 1500)),
            () => undefined,
          )
        }
        className="rounded-full border border-frenz-line px-2 py-0.5 text-[11px] font-bold text-frenz-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {done ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

/**
 * Add Frenz Coins by bank transfer (0357), on /wallet/deposit: the Frenz Bachs account number and the member's own wallet
 * number to put in the narration. Any amount, from any Nigerian bank. Shown only while the server says it's available
 * (the number exists, a naira rate is set, deposits are on). Moves no money: the Bachs webhook credits a transfer once
 * it arrives.
 */
export function BankTransferPanel() {
  const [info, setInfo] = useState<BankTransferInfo | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    void walletApi.bankTransfer(ctl.signal).then((r) => {
      if (r.ok) setInfo(r.data);
      else if (!wasAborted(r)) setInfo(null);
    });
    return () => ctl.abort();
  }, []);
  if (!info?.available || !info.account || !info.walletNumber) return null;
  const hold = holdLabel(info.holdHours);
  return (
    <>
      <SectionTitle>Or send a bank transfer (Nigeria)</SectionTitle>
      <DetailList
        rows={[
          ["Bank", info.account.bankName],
          ["Account number", <CopyRow key="n" label="account number" value={info.account.accountNumber} />],
          ["Account name", info.account.accountName],
          ["Narration", <CopyRow key="w" label="wallet number" value={info.walletNumber} />],
          ["Rate", info.koboPerUsd ? `${nairaText(info.koboPerUsd)} = $1.00` : "—"],
        ]}
      />
      <Notice tone="info" className="mt-3">
        Put your wallet number <strong>{info.walletNumber}</strong> in the transfer narration (description), then send any amount. Bachs takes 1&nbsp;% (at most ₦300) and the rest becomes Frenz Coins at the rate above{hold ? `, spendable after a ${hold} hold` : ""}. Without the wallet number our team matches it by hand, which takes longer.
      </Notice>
      {info.recent.length ? (
        <DetailList
          className="mt-3"
          rows={info.recent.map((t) => [`${nairaText(t.paidMinor)} · ${new Date(t.receivedAt).toLocaleDateString()}`, t.amountCents !== null ? `${STATUS[t.status]} ${fc(t.amountCents)}` : STATUS[t.status]])}
        />
      ) : null}
    </>
  );
}
