import { cardUsdSwitchOn } from "@/lib/bachs/card-usd-switch";

import { BachsCardUsdSwitch } from "./bachs-card-usd-switch";

/** Admin → Pricing → USD card (Bachs): reads the switch on its own, so the rest of the admin page never waits on it. */
export async function BachsCardUsdTab() {
  return <BachsCardUsdSwitch initialOn={await cardUsdSwitchOn()} />;
}
