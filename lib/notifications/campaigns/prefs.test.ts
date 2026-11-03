import { describe, expect, it } from "vitest";

import { channelsOf, choiceOf, ENGAGEMENT_CATEGORIES, parseEngagementPrefs, withChoice } from "@/lib/notifications/campaigns/prefs";

describe("engagement channel choices (0322 engagement_prefs)", () => {
  it("nothing stored: every category on both channels", () => {
    for (const raw of [undefined, null, {}, [], "x", 42]) {
      const p = parseEngagementPrefs(raw);
      for (const c of ENGAGEMENT_CATEGORIES) expect(p[c], `${String(raw)} ${c}`).toEqual({ push: true, email: true });
    }
  });

  it("only an explicit false turns a channel off — junk reads as on", () => {
    const p = parseEngagementPrefs({ come_back: { push: false, email: "no" }, onboarding: { email: false }, feature_tips: null, made_up: { push: false } });
    expect(p.come_back).toEqual({ push: false, email: true });
    expect(p.onboarding).toEqual({ push: true, email: false });
    expect(p.feature_tips).toEqual({ push: true, email: true });
    expect("made_up" in p).toBe(false);
  });

  it("email only, push only, both and neither all round-trip", () => {
    for (const choice of ["both", "push", "email", "none"] as const) expect(choiceOf(channelsOf(choice))).toBe(choice);
  });

  it("changing one category keeps the others and stores nothing unknown", () => {
    const next = withChoice({ come_back: { push: false, email: true }, made_up: { push: false } }, "chat_reminders", "email");
    expect(next.chat_reminders).toEqual({ push: false, email: true });
    expect(next.come_back).toEqual({ push: false, email: true });
    expect(Object.keys(next).sort()).toEqual([...ENGAGEMENT_CATEGORIES].sort());
  });

  it("teeth: an unknown category is refused, not stored", () => {
    expect(() => withChoice({}, "made_up" as never, "none")).toThrow(/unknown engagement category/);
  });
});
