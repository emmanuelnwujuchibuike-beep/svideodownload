import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { canGenerate, DURATIONS, FREE_VIDEO, IOS_FREE_LINE, phaseOf, pollDelay, priceLine, PROMPT_MAX, RESOLUTIONS, statusText } from "./video-rules";

const root = resolve(__dirname, "../../../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

describe("Text to Video in the app", () => {
  it("offers the website's lengths and the server's resolutions and prompt limit", () => {
    expect(read("features/ai/video/text-to-video-workspace.tsx")).toContain(`const DURATIONS = [${DURATIONS.join(", ")}] as const;`);
    expect(read("lib/ai/kling/features/capabilities.ts")).toContain(`KLING_VIDEO_RESOLUTIONS = [${RESOLUTIONS.map((r) => `"${r}"`).join(", ")}] as const`);
    expect(read("lib/ai/kling/features/capabilities.ts")).toContain(`prompt: { maxChars: ${PROMPT_MAX} }`);
  });

  it("never generates on iPhone until Apple's in-app purchase exists", () => {
    const q = { ok: true as const, quote: { credits: 60, billableSeconds: 5, resolution: "720p" } as never };
    // the iPhone app generates only the complimentary video
    expect(canGenerate("ios", q)).toBe(false);
    expect(canGenerate("ios", { ...q, complimentary: { eligible: true } })).toBe(true);
    expect(canGenerate("android", q)).toBe(true);
    expect(canGenerate("android", { ok: false, reason: "x" })).toBe(false);
    expect(FREE_VIDEO).toEqual({ seconds: "3", resolution: "720p", sound: false });
    expect(IOS_FREE_LINE).not.toMatch(/soon|credit|price|buy|web/i);
  });

  it("reads every server status", () => {
    const statuses = [...read("lib/ai/jobs.ts").matchAll(/^\s+"(\w+)",$/gm)].map((m) => m[1]!);
    for (const s of ["queued", "waiting", "acquiring", "processing", "finalizing"]) expect(statuses).toContain(s);
    expect(phaseOf("processing")).toBe("running");
    expect(phaseOf("completed")).toBe("done");
    expect(phaseOf("failed")).toBe("failed");
    expect(phaseOf("expired")).toBe("failed");
    expect(statusText({ status: "failed", error: { code: "X", message: "Kling refused it." } })).toBe("Kling refused it.");
  });

  it("asks less often as a job runs on", () => {
    expect(pollDelay(10_000)).toBeLessThan(pollDelay(120_000));
    expect(pollDelay(120_000)).toBeLessThan(pollDelay(600_000));
  });

  it("shows only the server's price or reason", () => {
    expect(priceLine(null)).toBeNull();
    expect(priceLine({ ok: false, reason: "Too long." })).toBe("Too long.");
    const quote = { feature: "ai_text_to_video", resolution: "720p", seconds: 5, billableSeconds: 5, totalCents: 120, credits: 60, pricingVersion: 1 };
    expect(priceLine({ ok: true, quote })).toBe("60 credits · 5s · 720p");
    expect(priceLine({ ok: true, quote, complimentary: { eligible: true } })).toBe("Free — your complimentary video");
    // on iPhone, never a price: only free or why not
    expect(priceLine({ ok: true, quote }, "ios")).not.toMatch(/credit|\d+s/);
    expect(priceLine({ ok: true, quote, complimentary: { available: false } }, "ios")).toBe("Your complimentary video has been used.");
  });
});
