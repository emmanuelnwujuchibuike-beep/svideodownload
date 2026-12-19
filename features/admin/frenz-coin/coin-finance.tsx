"use client";

import type { CoinFinance as Finance } from "@/lib/coin/finance";

import { useAdminRead } from "./coin-admin-data";
import { BTN, Card, Empty, Message, usd, when } from "./coin-admin-ui";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/**
 * Admin → Frenz Coin → Finance (Financial Ecosystem 2.0). GET /api/admin/wallet/coin-finance — every number from the
 * ledger. Exclusive Sub has its own finance page; it never appears here.
 */
export function CoinFinance() {
  const r = useAdminRead<Finance>("/api/admin/wallet/coin-finance");
  if (r.loading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (r.error || !r.data) return <Message kind="error">{r.error ?? "Couldn't load it."}</Message>;
  const f = r.data;
  const o = f.outstanding;
  return (
    <div className="grid gap-4">
      <Card
        title="Outstanding Frenz Coin"
        action={
          <button type="button" className={`${BTN} border border-border`} onClick={() => void r.reload()} disabled={r.refreshing}>
            {r.refreshing ? "Refreshing…" : "Refresh"}
          </button>
        }
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <Stat label="In wallets" value={usd(o.balanceCents)} hint={`${o.wallets} wallets · ${usd(o.pendingCents)} on deposit hold`} />
          <Stat label="Withdrawable" value={usd(o.withdrawableCents)} hint="web-funded coins only" />
          <Stat label="In withdrawal" value={usd(o.heldCents)} />
          <Stat label="Bought on iPhone" value={usd(o.appleCents)} hint="never withdrawn or sent" />
          <Stat label="Promotional" value={usd(o.promoCents)} hint="never withdrawn or sent, never expire" />
          <Stat label="Withdrawn (net)" value={usd(f.withdrawalsCents)} />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">As of {when(f.at)}.</p>
      </Card>

      <Card title={`Coins issued · ${usd(f.issuedCents)}`}>
        {f.deposits.length ? (
          <ul className="grid gap-1 text-sm">
            {f.deposits.map((d) => (
              <li key={d.source} className="flex items-center justify-between gap-2 border-t border-border py-1.5 first:border-t-0">
                <span>{d.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {d.count} · <span className="font-semibold text-foreground">{usd(d.cents)}</span> · last 30 days {usd(d.last30Cents)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No coins issued yet.</Empty>
        )}
      </Card>

      <Card title={`Spent · ${usd(f.spentCents)}`}>
        <ul className="grid gap-1 text-sm">
          {f.spending.map((s) => (
            <li key={s.category} className="border-t border-border py-1.5 first:border-t-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{s.label}</span>
                <span className="tabular-nums">
                  {usd(s.cents)} <span className="text-muted-foreground">· {s.count} · Apple coins {usd(s.appleCents)} · last 30 days {usd(s.last30Cents)}</span>
                </span>
              </div>
              {s.purposes.length > 1 ? <p className="text-xs text-muted-foreground">{s.purposes.map((p) => `${p.purpose} ${usd(p.cents)}`).join(" · ")}</p> : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Refunds and reversals">
        <div className="grid gap-2 sm:grid-cols-3">
          <Stat label="Refunded to wallets" value={usd(f.refundsCents)} />
          <Stat label="Deposits taken back" value={usd(f.reversalsCents)} hint="includes Apple refunds" />
          <Stat label="Apple refunds" value={usd(f.appleRefunds.revokedCents)} hint={`${f.appleRefunds.count} purchases revoked`} />
        </div>
      </Card>
    </div>
  );
}
