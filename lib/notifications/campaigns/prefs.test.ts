import { describe, expect, it } from "vitest";

import { channelsOf, choiceOf, ENGAGEMENT_CATEGORIES, parseEngagementPrefs, withChoice } from "@/lib/notifications/campaigns/prefs";

/**
 * Owner, 2026-11-06: activity EMAIL is off until the member turns it on themselves. Activity PUSH is always on and is not
 * a choice here (a member stops pushes with the global switches or their phone's settings).
 */
describe("engagement channel choices (0322 engagement_prefs)", () => {
  it("🔴 nothing stored: push on, email OFF, in every category", () => {
    for (const raw of [undefined, null, {}, [], "x", 42]) {
      const p = parseEngagementPrefs(raw);
      for (const c of ENGAGEMENT_CATEGORIES) expect(p[c], `${String(raw)} ${c}`).toEqual({ push: true, email: false });
    }
  });

  it("only an explicit true turns the email on; junk is off", () => {
    const p = parseEngagementPrefs({ come_back: { email: true }, onboarding: { email: "yes" }, feature_tips: { email: 1 }, made_up: { email: true } });
    expect(p.come_back.email).toBe(true);
    expect(p.onboarding.email).toBe(false);
    expect(p.feature_tips.email).toBe(false);
    expect("made_up" in p).toBe(false);
  });

  it("teeth: a stored push:false (from before the rule) never turns push off", () => {
    const p = parseEngagementPrefs({ come_back: { push: false, email: true }, chat_reminders: { push: false, email: false } });
    expect(p.come_back).toEqual({ push: true, email: true });
    expect(p.chat_reminders).toEqual({ push: true, email: false });
  });

  it("a choice keeps only its email half: push stays on whatever is chosen", () => {
    expect(channelsOf("none")).toEqual({ push: true, email: false });
    expect(channelsOf("email")).toEqual({ push: true, email: true });
    expect(choiceOf(channelsOf("both"))).toBe("both");
    expect(choiceOf(channelsOf("none"))).toBe("push");
  });

  it("changing one category keeps the others and stores nothing unknown", () => {
    const next = withChoice({ come_back: { email: true }, made_up: { push: false } }, "chat_reminders", "email");
    expect(next.chat_reminders).toEqual({ push: true, email: true });
    expect(next.come_back).toEqual({ push: true, email: true });
    expect(next.onboarding).toEqual({ push: true, email: false });
    expect(Object.keys(next).sort()).toEqual([...ENGAGEMENT_CATEGORIES].sort());
  });

  it("teeth: an unknown category is refused, not stored", () => {
    expect(() => withChoice({}, "made_up" as never, "none")).toThrow(/unknown engagement category/);
  });
});
