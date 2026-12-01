"use client";

import { useEffect, useState } from "react";

import { formatTrialDate, formatTrialDay } from "@/lib/trial/pro-trial";

/**
 * A trial date in the VIEWER's time zone. The server renders it in UTC (labelled), and the browser swaps in local time
 * once, after mount — so a charge at 2:15 PM in Lagos never reads as 1:15 PM. No timer.
 */
export function LocalTrialDate({ at, withTime = true }: { at: string; withTime?: boolean }) {
  const [text, setText] = useState(() => (withTime ? `${formatTrialDate(at, "UTC")} UTC` : formatTrialDay(at, "UTC")));
  useEffect(() => setText(withTime ? formatTrialDate(at) : formatTrialDay(at)), [at, withTime]);
  return <time dateTime={at}>{text}</time>;
}
