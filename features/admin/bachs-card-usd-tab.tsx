import { cardUsdSettings } from "@/lib/bachs/card-usd-switch";

import { BachsCardUsdSwitch } from "./bachs-card-usd-switch";

/** Admin → Pricing → USD card (Bachs): reads the switch and the card fee on its own, so the rest of the admin page never waits on it. */
export async function BachsCardUsdTab() {
  const { on, feeCents } = await cardUsdSettings();
  return <BachsCardUsdSwitch initialOn={on} initialFeeCents={feeCents} />;
}
