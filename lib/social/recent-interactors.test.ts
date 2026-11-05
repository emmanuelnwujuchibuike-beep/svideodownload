import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { lagosDaytime } = await import("@/lib/social/recent-interactors");
const { MEMBER_EMAIL_KINDS } = await import("@/lib/email/consent");

describe("recent-interaction push + email (owner 2026-11-05)", () => {
  it("never pushes or emails late at night in Lagos (UTC+1)", () => {
    expect(lagosDaytime(new Date("2026-11-05T06:00:00Z"))).toBe(true); // 07:00 Lagos
    expect(lagosDaytime(new Date("2026-11-05T20:59:00Z"))).toBe(true); // 21:59 Lagos
    expect(lagosDaytime(new Date("2026-11-05T21:00:00Z"))).toBe(false); // 22:00 Lagos
    expect(lagosDaytime(new Date("2026-11-05T23:30:00Z"))).toBe(false); // 00:30 Lagos
    expect(lagosDaytime(new Date("2026-11-05T05:59:00Z"))).toBe(false); // 06:59 Lagos
  });
  it("the email is social (optional), not marketing — so it never enters the campaigns' 3-a-day cap", () => {
    expect((MEMBER_EMAIL_KINDS as Record<string, string>).friend_activity).toBe("optional");
  });
});

describe("campaign window is also judged in Lagos time", () => {
  it("22:22 Lagos is outside 07-22 even for a member with no timezone (UTC 21:22)", async () => {
    const { inLocalWindow } = await import("@/lib/notifications/campaigns/segments");
    expect(inLocalWindow(new Date("2026-11-05T21:22:00Z"), null, 7, 22)).toBe(false);
    expect(inLocalWindow(new Date("2026-11-05T12:00:00Z"), null, 7, 22)).toBe(true);
  });
});
