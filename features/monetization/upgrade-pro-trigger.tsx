"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { checkLimitSoon } from "@/features/downloads/limit-state";
import { UPGRADE_PRO_EVENT, type LimitPeriod, type UpgradeAsk } from "@/lib/monetization/upgrade-event";

/**
 * The daily-limit Upgrade to Pro sheet, mounted once in the app shell (owner, 2026-11-27). One listener until it is
 * asked for; the sheet itself is a dynamic import, so no page pays for it until a free member reaches the limit.
 */
const UpgradeProSheet = dynamic(() => import("@/features/monetization/upgrade-pro-sheet").then((m) => m.UpgradeProSheet), { ssr: false });

export function UpgradeProTrigger() {
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<LimitPeriod>("day");
  const [history, setHistory] = useState(false);
  useEffect(() => {
    const onAsk = (e: Event) => {
      const ask = (e as CustomEvent<UpgradeAsk>).detail;
      const p = typeof ask === "object" && ask ? ask.period : ask;
      setPeriod(p === "week" ? "week" : "day");
      setHistory(typeof ask === "object" && !!ask?.history);
      setOpen(true);
    };
    window.addEventListener(UPGRADE_PRO_EVENT, onAsk);
    /*
      Owner 2026-12-01: a few seconds after landing, a signed-in member at their limit has it known — and the sheet's code
      and price loaded — so the limit sheet opens INSTANTLY on the next paste or Download, before any fetch or ad.
    */
    const t = window.setTimeout(() => void checkLimitSoon(), 3000);
    return () => {
      window.removeEventListener(UPGRADE_PRO_EVENT, onAsk);
      window.clearTimeout(t);
    };
  }, []);
  return open ? <UpgradeProSheet period={period} history={history} onClose={() => setOpen(false)} /> : null;
}
