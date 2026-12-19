import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { FREE_GIFT_TITLE, freeGiftText, lipSyncFreeAvailable, videoFreeAvailable, voiceFreeAvailable } from "./free-gift";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const quote = { totalCents: 0, credits: 0, billableSeconds: 3, resolution: "720p" } as never;
const voice = (remaining: number, totalCents = 0, available = true) => ({ available, config: { enabled: true }, free: { allowance: 1, used: 1 - remaining, remaining }, quote: { totalCents } }) as never;

describe("owner 2026-12-19: free AI is the admin's and not always on — a gift, only while one is left", () => {
  it("🔴 the gift shows only when the server says a free creation is left", () => {
    expect(videoFreeAvailable({ ok: true, quote, complimentary: { available: true } })).toBe(true);
    expect(videoFreeAvailable({ ok: true, quote, complimentary: { available: false } })).toBe(false);
    expect(videoFreeAvailable({ ok: true, quote })).toBe(false);
    expect(videoFreeAvailable({ ok: false, reason: "x" })).toBe(false);
    expect(videoFreeAvailable(null)).toBe(false);
    expect(voiceFreeAvailable(voice(1))).toBe(true);
    expect(voiceFreeAvailable(voice(0))).toBe(false);
    expect(voiceFreeAvailable(voice(1, 500))).toBe(false);
    expect(voiceFreeAvailable(voice(1, 0, false))).toBe(false);
    expect(lipSyncFreeAvailable({ quote: {} as never, billing: { complimentary: true, remaining: 1, reason: null } })).toBe(true);
    expect(lipSyncFreeAvailable({ quote: {} as never, billing: { complimentary: false, remaining: 0, reason: null } })).toBe(false);
  });
  it("tapped, it says a free creation is available — and that free isn't always", () => {
    for (const k of ["video", "voice", "lipSync"] as const) {
      const t = freeGiftText(k, { remaining: 2 });
      expect(t.title).toBe(FREE_GIFT_TITLE);
      expect(t.body).toMatch(/aren't always available/);
      expect(t.body).toMatch(/voice cloning, lip sync and the other tools aren't always free/);
      expect(t.body).not.toMatch(/credit|price|buy|web|upgrade/i);
    }
    expect(freeGiftText("voice", { remaining: 2 }).body).toMatch(/^You can clone 2 voices free this month/);
  });
  it("🔴 no page keeps a standing 'free' promise", () => {
    for (const p of ["app/ai-video.tsx", "app/ai-voice-clone.tsx", "app/ai-lip-sync.tsx", "app/settings.tsx", "app/ai-write.tsx", "app/ai-chat.tsx", "features/ai/video-rules.ts", "features/ai/voice-clone-rules.ts", "features/ai/lip-sync-rules.ts"]) {
      const src = read(p);
      expect(src, p).not.toMatch(/IOS_(FREE|VOICE|LIP_SYNC)_LINE|Frenz AI here is free|makes your complimentary video|free voice each month|Free writing tools|It's free/);
    }
    expect(read("app/ai-voice-clone.tsx")).toMatch(/voiceFreeAvailable\(cfg\) \? <FreeGift kind="voice"/);
    expect(read("app/ai-lip-sync.tsx")).toMatch(/lipSyncFreeAvailable\(quote\) \? <FreeGift kind="lipSync"/);
  });
  it("the gift animates, and stays still for Reduce Motion", () => {
    const g = read("features/ai/FreeGift.tsx");
    expect(g).toMatch(/name="gift"/);
    expect(g).toMatch(/Animated\.loop/);
    expect(g).toMatch(/isReduceMotionEnabled/);
  });
});
