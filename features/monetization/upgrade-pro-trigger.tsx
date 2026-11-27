"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { UPGRADE_PRO_EVENT } from "@/lib/monetization/upgrade-event";

/**
 * The daily-limit Upgrade to Pro sheet, mounted once in the app shell (owner, 2026-11-27). One listener until it is
 * asked for; the sheet itself is a dynamic import, so no page pays for it until a free member reaches the limit.
 */
const UpgradeProSheet = dynamic(() => import("@/features/monetization/upgrade-pro-sheet").then((m) => m.UpgradeProSheet), { ssr: false });

export function UpgradeProTrigger() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener(UPGRADE_PRO_EVENT, onAsk);
    return () => window.removeEventListener(UPGRADE_PRO_EVENT, onAsk);
  }, []);
  return open ? <UpgradeProSheet onClose={() => setOpen(false)} /> : null;
}
