import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LIMIT_DEVICE_HELP } from "./limit-device-help";

/*
  Owner 2026-12-16: "change the daily and weekly limit wording to you have reach your daily limit on this device … only
  change is adding the on this device. and a small ! help that says creating another account carries same limit".
  Free limits count per phone (lib/api/download-quota.ts), so the words are true; a paid plan's message is untouched.
*/
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const surfaces = {
  sheet: read("features/monetization/upgrade-pro-sheet.tsx"),
  player: read("features/downloads/download-player.tsx"),
  card: read("features/downloads/floating-progress.tsx"),
};
const route = read("app/api/download/route.ts");

const ok = (s: typeof surfaces, r: string) =>
  s.sheet.includes("Weekly limit for free accounts reached on this device") &&
  s.sheet.includes("You&apos;ve reached today&apos;s free limit on this device") &&
  s.player.includes('"Weekly limit for free accounts reached on this device" : "Daily limit reached on this device"') &&
  s.card.includes('"Daily limit reached on this device"') &&
  Object.values(s).every((src) => src.includes("<LimitDeviceHelp")) &&
  r.includes("`Daily limit reached on this device. Upgrade to Pro to continue.`") &&
  r.includes("`Weekly limit reached on this device. Upgrade to Pro to continue.`") &&
  // a paid plan is counted per account, not per phone: its message does not say "on this device"
  r.includes("`Daily limit reached (${quota.limit}/day on the ${quota.plan} plan).`");

describe("the free limit says it is per device, with a ! that explains", () => {
  it("the help says a second account carries the same limit", () => {
    expect(LIMIT_DEVICE_HELP).toBe("Creating another account carries the same limit.");
  });
  it("every limit screen and the server say it", () => {
    expect(ok(surfaces, route)).toBe(true);
  });
  it("teeth: a screen without the words or the !, or a paid message that claims a device, fails", () => {
    expect(ok({ ...surfaces, card: surfaces.card.replace('"Daily limit reached on this device"', '"Daily limit reached"') }, route)).toBe(false);
    expect(ok({ ...surfaces, player: surfaces.player.replace("<LimitDeviceHelp", "<span") }, route)).toBe(false);
    expect(ok(surfaces, route.replace("/day on the ${quota.plan} plan).`", "/day on the ${quota.plan} plan) on this device.`"))).toBe(false);
  });
});
