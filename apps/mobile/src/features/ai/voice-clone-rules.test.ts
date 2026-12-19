import type { VoiceCloneConfigView } from "@frenzsave/sdk";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { canClone, sampleProblem, voiceCloneLine } from "./voice-clone-rules";

const cfg = (over: Partial<VoiceCloneConfigView> = {}): VoiceCloneConfigView => ({
  config: { enabled: true, priceLine: "Your first voice each month is free, then $2.00 a voice", freeClonesPerMonth: 1, samples: { minimum: 1, maximum: 3, maximumBytes: 10 * 1_048_576, minimumSecondsTotal: 30, maximumSecondsEach: 300, formatLabels: ["MP3"] } },
  free: { allowance: 1, used: 0, remaining: 1 },
  quote: { totalCents: 0, pricingConfigVersion: 1 },
  slots: { used: 0, total: 3 },
  available: true,
  unavailableReason: null,
  ...over,
});
const s = (size = 1000) => ({ uri: "file:///a.m4a", name: "a.m4a", mime: "audio/mp4", size });

describe("voice clone in the app", () => {
  it("iPhone makes only the month's free voice, and never shows a price", () => {
    expect(canClone("ios", cfg())).toBe(true);
    const paid = cfg({ free: { allowance: 1, used: 1, remaining: 0 }, quote: { totalCents: 200, pricingConfigVersion: 1 } });
    expect(canClone("ios", paid)).toBe(false);
    expect(voiceCloneLine(paid, "ios")).not.toMatch(/\$|credit|website/i);
    expect(canClone("android", paid)).toBe(true);
    expect(voiceCloneLine(paid, "android")).toMatch(/\$2\.00/);
  });
  it("full slots or an unavailable service stop it", () => {
    expect(canClone("android", cfg({ slots: { used: 3, total: 3 } }))).toBe(false);
    expect(canClone("android", cfg({ available: false, unavailableReason: "Paused" }))).toBe(false);
    expect(voiceCloneLine(cfg({ slots: { used: 3, total: 3 } }), "ios")).not.toMatch(/website/);
  });
  it("checks the recordings before sending", () => {
    expect(sampleProblem([], cfg())).toMatch(/Add a recording/);
    expect(sampleProblem([s(), s(), s(), s()], cfg())).toMatch(/up to 3/);
    expect(sampleProblem([s(20 * 1_048_576)], cfg())).toMatch(/under 10 MB/);
    expect(sampleProblem([s()], cfg())).toBeNull();
  });
  it("the screen asks for consent and the AI notice before it sends anything", () => {
    const screen = readFileSync(resolve(__dirname, "../../app/ai-voice-clone.tsx"), "utf8");
    expect(screen).toMatch(/await ensureAiConsent\(router\)/);
    expect(screen).toMatch(/CONSENT_LINE/);
    expect(screen).toMatch(/disabled=\{[^}]*!agreed/);
  });
});
