"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { CoinDepositMethods, FrenzCoinConfig } from "@/lib/coin/config";

import { postMoney } from "./coin-admin-data";
import { Badge, Card, Message, Toggle } from "./coin-admin-ui";

type SensitiveFetch = (input: RequestInfo, init?: RequestInit) => Promise<Response>;

const METHODS: { id: keyof CoinDepositMethods; label: string; hint: string }[] = [
  // 2026-12-11: Korapay is the one card / bank deposit (members in Africa). Paystack and Flutterwave take no new payments,
  // so their switches are gone from here; the rest of the world deposits crypto (its own tab).
  { id: "korapay", label: "Card and bank (Africa)", hint: "Bachs: naira by card or bank transfer in Nigeria, dollars by card elsewhere in Africa." },
];

/**
 * Admin → Frenz Coin → Deposit methods (owner, 2026-11-29: "turn off certain Frenz Coin deposit methods like Flutterwave
 * or Paystack, and when turned off it doesn't show on the deposit list"). One switch per method, saved on tap through the
 * audited money-settings path (POST /api/admin/landing { frenzCoin: { depositMethods } } — a fresh password, an audit
 * row). The switch moves at once and goes back if the save is refused. Off = not on the member's deposit list and
 * refused by the deposit route (lib/coin/deposits.ts). Stablecoin networks are switched in the Crypto tab.
 */
export function CoinDepositMethodsPanel({ config, sensitiveFetch }: { config: FrenzCoinConfig; sensitiveFetch: SensitiveFetch }) {
  const router = useRouter();
  const [on, setOn] = useState<CoinDepositMethods>(config.depositMethods);
  const [busy, setBusy] = useState<keyof CoinDepositMethods | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const flip = async (id: keyof CoinDepositMethods, v: boolean) => {
    if (busy) return;
    const before = on;
    setOn({ ...on, [id]: v });
    setBusy(id);
    setMsg(null);
    const r = await postMoney<{ ok?: boolean }>(sensitiveFetch, "/api/admin/landing", { frenzCoin: { depositMethods: { [id]: v } } });
    setBusy(null);
    if (!r.ok) {
      setOn(before);
      return setMsg({ kind: "error", text: r.error });
    }
    const name = METHODS.find((m) => m.id === id)?.label ?? id;
    setMsg({ kind: "ok", text: `${name} is ${v ? "on — members can deposit with it" : "off — hidden from the deposit list"}. Recorded in the audit log.` });
    router.refresh();
  };

  const none = !on.flutterwave && !on.paystack;
  return (
    <Card title="Deposit methods">
      <p className="mb-4 text-xs text-muted-foreground">A method switched off disappears from the member&apos;s deposit list and the server refuses it. Saving asks for your password.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {METHODS.map((m) => (
          <div key={m.id} className="flex items-start justify-between gap-3 rounded-2xl border border-border p-4">
            <Toggle id={`fc-dm-${m.id}`} label={m.label} checked={on[m.id]} onChange={(v) => void flip(m.id, v)} hint={m.hint} />
            <Badge tone={on[m.id] ? "green" : "gray"}>{busy === m.id ? "Saving…" : on[m.id] ? "On" : "Off"}</Badge>
          </div>
        ))}
      </div>
      {none ? (
        <div className="mt-3">
          <Message kind="info">Both are off: members can only deposit with crypto (if a network is on in the Crypto tab).</Message>
        </div>
      ) : null}
      {msg ? (
        <div className="mt-3">
          <Message kind={msg.kind}>{msg.text}</Message>
        </div>
      ) : null}
    </Card>
  );
}
