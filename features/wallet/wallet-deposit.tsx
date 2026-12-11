"use client";

import { useEffect, useRef, useState } from "react";

import { RegionChoice, type PaymentRegion } from "@/features/payments/region-choice";
import { useStickyState } from "@/features/ui/use-sticky-state";

import { type CryptoDeposit, type CryptoRailOption, type WalletSummary, walletApi } from "./api";
import { CryptoDepositPanel } from "./crypto-deposit";
import { coins, fc, holdLabel, newKey, parseCoinInput } from "./money";
import { amountProblem, depositGate, failMessage } from "./state";
import { ClockIcon, LockIcon } from "./wallet-icons";
import { ActionBar, AmountEntry, DetailList, Notice, PillButton, SectionTitle, SessionExpired, SubHeader, Unavailable, WalletScreen } from "./wallet-ui";

const QUICK = [1000, 2500, 5000, 10000];

/**
 * /wallet/deposit (design: Deposit). The member picks an amount and WHERE they pay from (2026-12-11): Africa → Korapay
 * (card, bank transfer, mobile money in their currency; the server checks the device really is in Africa), the rest of
 * the world → crypto (USDT · USDC, 0319). Nothing is pre-picked. The server records the attempt and hands back the
 * checkout. Nothing is credited here — the payment is verified by the server when they come back (and by the webhook
 * regardless), then the coins sit on hold for the published hold period. No card fee, no markup: 1 FC = $1.
 */
type Pick = "korapay" | "crypto";

export function WalletDeposit({ summary, korapay = false, cryptoRails = [], cryptoDeposit = null, initialPick = null, initialAmount = null }: { summary: WalletSummary; korapay?: boolean; cryptoRails?: CryptoRailOption[]; cryptoDeposit?: CryptoDeposit | null; initialPick?: "crypto" | null; initialAmount?: string | null }) {
  const [raw, setRaw] = useStickyState("wallet-deposit-amount", 0, "");
  // arriving from Subscribe's "Crypto" choice: the subscription's price, once
  useEffect(() => {
    if (initialAmount) setRaw(initialAmount);
  }, [initialAmount, setRaw]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ msg: string; expired: boolean } | null>(null);
  const [touched, setTouched] = useState(false);
  // the member's region, picked by hand (arriving from Subscribe's "Crypto" choice = the rest of the world, already picked)
  const [region, setRegion] = useState<PaymentRegion | null>(initialPick === "crypto" ? "world" : null);
  const pick: Pick | null = region === "africa" ? "korapay" : region === "world" ? "crypto" : null;
  const [rail, setRail] = useState<string | null>(cryptoRails[0]?.id ?? null);
  // an open crypto deposit (0319) takes the screen until it is decided — one at a time
  const [crypto, setCrypto] = useState<CryptoDeposit | null>(cryptoDeposit && (cryptoDeposit.status === "awaiting_payment" || cryptoDeposit.status === "submitted") ? cryptoDeposit : null);
  // one key per amount and provider: a double tap or a retry of the same choice is the same deposit attempt
  const key = useRef<{ cents: number; provider: Pick | null; rail: string | null; key: string } | null>(null);

  // back from the checkout via the browser's back button: the page comes out of the back-forward cache as it was left,
  // "Opening checkout…" included — let the member act again (the same key makes a second tap the same attempt)
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const gate = depositGate(summary);
  if (gate.open && crypto)
    return (
      <WalletScreen label="Deposit">
        <SubHeader title="Deposit in crypto" />
        <CryptoDepositPanel deposit={crypto} onDone={() => setCrypto(null)} />
      </WalletScreen>
    );
  if (!gate.open)
    return (
      <WalletScreen label="Deposit">
        <SubHeader title="Deposit" />
        <Unavailable title={gate.title}>{gate.message}</Unavailable>
      </WalletScreen>
    );

  const d = summary.deposits;
  const cents = parseCoinInput(raw);
  const problem = amountProblem(cents, d);
  const quick = QUICK.filter((q) => q >= d.minCents && q <= d.maxCents);
  const hold = holdLabel(d.holdHours);

  const chosenRail = cryptoRails.find((r) => r.id === rail) ?? null;
  const start = async () => {
    setTouched(true);
    if (problem || cents == null || busy) return;
    if (!pick) return setError({ msg: "Choose where you're paying from first.", expired: false });
    if (!key.current || key.current.cents !== cents || key.current.provider !== pick || key.current.rail !== rail) key.current = { cents, provider: pick, rail, key: newKey("dep") };
    setBusy(true);
    setError(null);
    if (pick === "crypto") {
      if (!chosenRail) return setBusy(false);
      const c = await walletApi.cryptoDeposit({ amountCents: cents, idempotencyKey: key.current.key, rail: chosenRail.id });
      setBusy(false);
      if (!c.ok) return setError({ msg: failMessage(c, "deposit"), expired: c.session === "expired" });
      key.current = null;
      return setCrypto(c.data.deposit);
    }
    const r = await walletApi.deposit({ amountCents: cents, idempotencyKey: key.current.key, region: "africa" });
    if (!r.ok) {
      setBusy(false);
      return setError({ msg: failMessage(r, "deposit"), expired: r.session === "expired" });
    }
    // to the provider's checkout; on return the wallet asks the server what actually happened
    window.location.assign(r.data.url);
  };

  return (
    <WalletScreen label="Deposit">
      <SubHeader title="Deposit" />

      <section className="mx-4 mt-4 flex flex-col gap-4 rounded-[30px] px-5 pb-5 pt-6 text-white" style={{ background: "radial-gradient(90% 80% at 100% 0%, hsl(var(--frenz-magenta) / 0.55) 0%, hsl(var(--frenz-magenta) / 0) 60%), radial-gradient(90% 80% at 0% 100%, hsl(var(--frenz-blue) / 0.8) 0%, hsl(var(--frenz-blue) / 0) 62%), hsl(247 21% 8%)" }}>
        <AmountEntry id="deposit-amount" label="Amount to add" value={raw} onChange={setRaw} dark hint={cents ? `You pay $${coins(cents)} USD` : `Between ${fc(d.minCents)} and ${fc(d.maxCents)}`} disabled={busy} />
        {quick.length ? (
          <div className="flex flex-wrap justify-center gap-2" aria-label="Quick amounts">
            {quick.map((q) => (
              <button key={q} type="button" disabled={busy} onClick={() => setRaw(String(q / 100))} aria-pressed={cents === q} className="h-9 rounded-full border border-white/20 bg-white/10 px-4 text-[13px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-white aria-pressed:bg-white aria-pressed:text-frenz-ink">
                {coins(q)}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <RegionChoice
        className="mx-4 mt-5"
        value={region}
        onChange={(r) => {
          setRegion(r);
          setError(null);
        }}
        disabled={busy}
        africaAvailable={korapay}
        worldAvailable={cryptoRails.length > 0}
      />

      {pick === "crypto" && cryptoRails.length ? (
        <>
          <SectionTitle>Coin and network</SectionTitle>
          <div role="radiogroup" aria-label="Coin and network" className="mx-4 flex flex-col gap-2">
            {cryptoRails.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={rail === r.id} disabled={busy} onClick={() => setRail(r.id)} className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2 text-left outline-none transition active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-foreground aria-checked:ring-1 aria-checked:ring-foreground">
                <span className="text-[14px] font-bold">{r.asset}</span>
                <span className="text-[12px] text-muted-foreground">{r.networkName}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}

      {touched && problem ? (
        <p role="alert" className="mx-5 mt-3 text-[13px] font-semibold text-rose-700 dark:text-rose-300">
          {problem}
        </p>
      ) : null}

      <SectionTitle>Summary</SectionTitle>
      <DetailList
        rows={[
          ["You get", cents ? `${fc(cents)}` : "—"],
          ["Rate", pick === "crypto" && chosenRail ? `1 ${chosenRail.asset} = 1 FC` : "1 FC = $1.00"],
          ["Deposit fee", "None"],
          ["Spendable", pick === "crypto" ? (hold ? `Once checked, after a ${hold} hold` : "Once our team has checked it") : hold ? `After a ${hold} hold` : "Right away"],
        ]}
        total={pick === "crypto" && chosenRail ? ["You send", cents ? `${coins(cents)} ${chosenRail.asset}` : "—"] : ["You pay", cents ? `$${coins(cents)}` : "—"]}
      />

      {hold ? (
        <Notice tone="info" title="Why the short hold?" className="mt-4">
          New deposits show in your wallet straight away but stay on hold for {hold} before you can send or withdraw them. It protects you and other members from reversed payments.
        </Notice>
      ) : null}

      {error ? <div className="mt-3">{error.expired ? <SessionExpired next="/wallet/deposit" /> : <Notice tone="error">{error.msg}</Notice>}</div> : null}

      <ActionBar
        hint={
          <>
            <LockIcon size={13} /> {pick === "crypto" ? "You'll get our address for this network next. Nothing is charged here." : pick === "korapay" ? <>Paid securely through Korapay. You&apos;ll come back here when it&apos;s done.</> : <>Choose where you&apos;re paying from to continue.</>}
          </>
        }
      >
        <PillButton onClick={() => void start()} disabled={busy} aria-busy={busy}>
          {busy ? (
            <>
              <ClockIcon size={18} /> Opening checkout…
            </>
          ) : pick === "crypto" ? (
            "Get the deposit address"
          ) : cents && !problem ? (
            `Continue to pay $${coins(cents)}`
          ) : (
            "Continue to payment"
          )}
        </PillButton>
      </ActionBar>
    </WalletScreen>
  );
}
