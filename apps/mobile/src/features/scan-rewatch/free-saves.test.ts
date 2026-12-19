import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { newDeviceId } from "../../lib/device-id";
import { allowanceView, APP_FREE_SAVES, FREE_SAVES_USED_UP, saveErrorMessage } from "./save-plan";

// hoisted by vitest above the imports
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

const root = resolve(__dirname, "../../../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

describe("0359/0365: free saves per month in the app, each after a reward ad", () => {
  it("the app's default number is the server's", () => {
    const server = read("lib/downloads/app-limits-config.ts");
    expect(server).toContain(`freeMonthlySaves: ${APP_FREE_SAVES},`);
  });
  it("Pro saves with no count; free shows what's left this month and when it comes back", () => {
    const a = { pro: false, freeLimit: 5, freeUsed: 2, resetsAt: "2027-01-01T00:00:00.000Z", rewardAd: true };
    expect(allowanceView({ ...a, pro: true, freeUsed: 9 }, true)).toEqual({ canSave: true, line: null });
    expect(allowanceView(a, true)).toEqual({ canSave: true, line: "3 of 5 free saves left this month · back on 1 Jan. Each save plays a short ad." });
    expect(allowanceView({ ...a, rewardAd: false }, true).line).toBe("3 of 5 free saves left this month · back on 1 Jan.");
    // unknown (signed out, or the count couldn't be read): the server decides
    expect(allowanceView(null, true).canSave).toBe(true);
  });
  it("🔴 used up: Save is off until the 1st; iPhone never names a plan to buy", () => {
    const a = { pro: false, freeLimit: 5, freeUsed: 5, resetsAt: "2027-01-01T00:00:00.000Z" };
    expect(allowanceView(a, true)).toEqual({ canSave: false, line: "You've used this month's free saves. They come back on 1 Jan." });
    expect(allowanceView(a, false).line).toMatch(/Pro members save without a monthly limit\.$/);
    expect(allowanceView({ ...a, freeLimit: 0, freeUsed: 0 }, true)).toEqual({ canSave: false, line: "Saving isn't available on this account right now." });
    expect(allowanceView(a, true).line).not.toMatch(/Pro|upgrade|buy/i);
  });
  it("🔴 a 402 from the save is the used-up sentence, not the admin switch's (403)", () => {
    expect(saveErrorMessage(new Error("Unable to download file: 402"))).toBe(FREE_SAVES_USED_UP);
    expect(saveErrorMessage(new Error("Unable to download file: 403"))).not.toBe(FREE_SAVES_USED_UP);
  });
  it("the download sends the install id; the id is random 32-hex", () => {
    expect(read("apps/mobile/src/features/scan-rewatch/save-items.ts")).toMatch(/"X-Frenz-Device": device/);
    expect(read("lib/sdk/transport.ts")).toMatch(/headers\["X-Frenz-Device"\] = device/);
    expect(newDeviceId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newDeviceId()).not.toBe(newDeviceId());
  });
});

describe("Arcade (renamed from Tools, 2026-12-18)", () => {
  it("is called Arcade and has no History row (History is reached from Scan & Rewatch's See all)", () => {
    const sheet = read("apps/mobile/src/app/arcade.tsx");
    expect(sheet).toMatch(/>\s*Arcade\s*</);
    expect(sheet).not.toMatch(/href: "\/history"/);
    expect(read("apps/mobile/src/app/scan-rewatch.tsx")).toMatch(/label: "See all", onPress: \(\) => router\.push\("\/history"\)/);
    const profile = read("apps/mobile/src/app/(tabs)/profile.tsx");
    expect(profile).not.toMatch(/"\/tools"|label="Tools"|accessibilityLabel="Tools"/);
    expect(profile).toMatch(/router\.push\("\/arcade"\)/);
    expect(read("apps/mobile/src/app/_layout.tsx")).toMatch(/name="arcade"/);
  });
});
