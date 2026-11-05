import { describe, expect, it } from "vitest";

import { type EngagementInputs, messageAlertsCard, productUpdatesCard } from "@/features/account/engagement-settings-model";
import { parseEngagementPrefs } from "@/lib/notifications/campaigns/prefs";

/* The two Phase 3 settings cards: what they offer, where every switch starts, and what they say. */

const base: EngagementInputs = {
  masterEnabled: true,
  pushEnabled: true,
  optionalEmail: true,
  messageEmail: { on: true, hasPush: true, ready: true },
  engagement: { prefs: parseEngagementPrefs({}), ready: true },
  marketing: { answer: null, effective: true, ready: true },
};
const switchesOf = (rows: ReturnType<typeof messageAlertsCard>["rows"]) => Object.fromEntries(rows.flatMap((r) => r.switches.map((s) => [s.id, s.on])));
const words = (m: ReturnType<typeof messageAlertsCard>) => JSON.stringify(m);

describe("the Messages card", () => {
  it("new-message email (the existing switch) and the unread reminder with push AND email", () => {
    const m = messageAlertsCard(base);
    expect(m.rows.map((r) => r.id)).toEqual(["chat-messages", "chat-reminders"]);
    expect(m.rows[0]!.switches.map((s) => s.target)).toEqual([{ field: "messageEmail" }]);
    expect(m.rows[1]!.switches.map((s) => s.label)).toEqual(["Push", "Email"]);
  });

  it("starts every switch where it is saved — push only, email only, both, neither", () => {
    for (const [push, email] of [[true, true], [true, false], [false, true], [false, false]] as const) {
      const s = switchesOf(messageAlertsCard({ ...base, engagement: { prefs: parseEngagementPrefs({ chat_reminders: { push, email } }), ready: true } }).rows);
      expect([s["chat_reminders-push"], s["chat_reminders-email"]]).toEqual([push, email]);
    }
  });

  it("says where mention / comment / follow pushes live instead of inventing switches for them", () => {
    expect(words(messageAlertsCard(base))).toContain("use the Social switch above");
  });

  it("a global switch that silences the card says so in words", () => {
    expect(words(messageAlertsCard({ ...base, pushEnabled: false }))).toContain("Push notifications are off above");
    expect(words(messageAlertsCard({ ...base, optionalEmail: false }))).toContain("Optional emails are off");
    expect(words(messageAlertsCard({ ...base, masterEnabled: false }))).toContain("All notifications are switched off above");
  });

  it("without push on a device, the new-message email row explains why it cannot be turned off yet", () => {
    expect(messageAlertsCard({ ...base, messageEmail: { on: true, hasPush: false, ready: true } }).rows[0]!.hint).toMatch(/turn on push/);
  });

  it("before 0322 the reminder row is left out and the card says it is coming", () => {
    const m = messageAlertsCard({ ...base, engagement: { prefs: parseEngagementPrefs({}), ready: false } });
    expect(m.rows.map((r) => r.id)).toEqual(["chat-messages"]);
    expect(m.notes.join(" ")).toContain("arrive with the next update");
  });
});

describe("the Product updates card — D1 wording", () => {
  it("never answered: the switch starts ON with 'You haven't chosen yet' — and nothing calls it an opt-in", () => {
    const m = productUpdatesCard(base);
    const marketing = m.rows.find((r) => r.id === "marketing")!;
    expect(marketing.switches[0]!.on).toBe(true);
    expect(marketing.hint).toBe("You haven't chosen yet, so these are on.");
    expect(words(m)).toContain("on unless you turn them off");
    expect(words(m).toLowerCase()).not.toMatch(/opt(ed)?[ -]?in/);
  });

  it("an explicit no starts OFF and says the email switches below have no effect", () => {
    const m = productUpdatesCard({ ...base, marketing: { answer: false, effective: false, ready: true } });
    expect(m.rows.find((r) => r.id === "marketing")!.switches[0]!.on).toBe(false);
    expect(m.rows.find((r) => r.id === "marketing")!.hint).toBeUndefined();
    expect(words(m)).toContain("Product update emails are off");
  });

  it("tells the truth about age (D2) without revealing the member's own status", () => {
    expect(words(productUpdatesCard(base))).toContain("only go to members who have confirmed they're 18 or older");
  });

  it("the three engagement kinds, each with push and email, starting where saved", () => {
    const m = productUpdatesCard({ ...base, engagement: { prefs: parseEngagementPrefs({ come_back: { push: false, email: true } }), ready: true } });
    expect(m.rows.map((r) => r.id)).toEqual(["marketing", "onboarding", "feature-tips", "come-back"]);
    const s = switchesOf(m.rows);
    expect([s["come_back-push"], s["come_back-email"], s["onboarding-push"]]).toEqual([false, true, true]);
  });
});
