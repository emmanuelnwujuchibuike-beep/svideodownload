import { describe, expect, it } from "vitest";

import { MEMBER_EMAIL_KINDS } from "@/lib/email/consent";

import { ACTIVATION_RULES, AUDIENCE_META, AUDIENCES, CAMPAIGN_TYPES, CampaignInput, displayStatus, newCampaignKey, sendsNow, toCampaignDef, TRANSITIONS, TYPE_META } from "./custom";
import { CAMPAIGN_KEY_RE } from "./registry";

/* Phase 4: the admin-created campaign model — validation, audiences, derived status and the engine definition. */

const VALID = {
  name: "Try Frenz AI",
  description: "Nudge members who have not tried AI",
  type: "feature_tips",
  audience: "not_explored",
  channels: ["push", "email"],
  email: { subject: "Make a video from a photo", heading: "Your photo, moving", body: "Frenz AI turns one photo into a short video.", ctaLabel: "Try it", ctaPath: "/ai", image: null },
  push: { title: "Try Frenz AI", body: "Turn a photo into a video.", url: "/ai" },
  startsAt: "2026-11-04T09:00:00.000Z",
  endsAt: "2026-11-30T09:00:00.000Z",
  localWindow: { start: 10, end: 20 },
};
const parse = (patch: Record<string, unknown>) => CampaignInput.safeParse({ ...VALID, ...patch });

describe("validation (server-side, shared by the API and the store)", () => {
  it("accepts a complete campaign", () => {
    expect(CampaignInput.safeParse(VALID).success).toBe(true);
  });

  it("refuses links that leave the app, hit the API or are protocol-relative", () => {
    for (const url of ["https://evil.example/x", "//evil.example", "/api/admin/users", "javascript:alert(1)", "ai"]) {
      expect(parse({ push: { ...VALID.push, url } }).success, url).toBe(false);
      expect(parse({ email: { ...VALID.email, ctaPath: url } }).success, url).toBe(false);
    }
  });

  it("refuses an http image, an end before the start, no channel, an unknown field and an over-long subject", () => {
    expect(parse({ email: { ...VALID.email, image: { src: "http://x.example/a.png", alt: "pic" } } }).success).toBe(false);
    expect(parse({ endsAt: "2026-11-01T00:00:00.000Z" }).success).toBe(false);
    expect(parse({ channels: [] }).success).toBe(false);
    expect(parse({ status: "active" }).success).toBe(false);
    expect(parse({ email: { ...VALID.email, subject: "x".repeat(79) } }).success).toBe(false);
    expect(parse({ localWindow: { start: 20, end: 10 } }).success).toBe(false);
  });

  it("teeth: the in-app rule is what refuses a foreign link (a valid path passes the same field)", () => {
    expect(parse({ push: { ...VALID.push, url: "/messages" } }).success).toBe(true);
  });
});

describe("audiences", () => {
  it("offer exactly the D3 inactivity bands, each ending where the next begins, and nothing from 180 days", () => {
    const bands = AUDIENCES.filter((a) => a.startsWith("inactive_")).map((a) => AUDIENCE_META[a].trigger) as { type: string; days: number; untilDays: number }[];
    expect(bands.map((b) => b.days)).toEqual([2, 5, 10, 21, 30, 60, 90, 120, 150]);
    for (let i = 0; i < bands.length - 1; i++) expect(bands[i]!.untilDays).toBe(bands[i + 1]!.days);
    expect(bands.at(-1)!.untilDays).toBe(180);
    const notRecent = AUDIENCE_META.not_recent.trigger as { days: number; untilDays: number };
    expect([notRecent.days, notRecent.untilDays]).toEqual([2, 180]);
  });

  it("everyone (first), new members, not explored, not recent are offered", () => {
    // 2026-11-05 (owner): "all old users should receive the push and email once activated"
    expect(AUDIENCES.slice(0, 4)).toEqual(["everyone", "new_members", "not_explored", "not_recent"]);
    expect(AUDIENCE_META.everyone.trigger).toEqual({ type: "everyone" });
    expect(AUDIENCE_META.not_explored.trigger).toMatchObject({ type: "feature_segment", segment: "any" });
  });
});

describe("campaign types use existing kinds only", () => {
  it("every type sends MARKETING email (D1 + D2 apply) and maps to an existing notification type", () => {
    for (const t of CAMPAIGN_TYPES) expect(MEMBER_EMAIL_KINDS[TYPE_META[t].emailKind], t).toBe("marketing");
  });
});

describe("derived status", () => {
  const row = (status: "draft" | "active" | "paused" | "archived", startsAt: string, endsAt: string | null) => ({ status, content: { v: 1, custom: true, ...VALID, startsAt, endsAt } });
  const now = new Date("2026-11-10T12:00:00Z");
  it("active before its start is Scheduled, inside its dates Active, after its end Completed", () => {
    expect(displayStatus(row("active", "2026-11-11T00:00:00Z", null), now)).toBe("scheduled");
    expect(displayStatus(row("active", "2026-11-01T00:00:00Z", "2026-11-20T00:00:00Z"), now)).toBe("active");
    expect(displayStatus(row("active", "2026-11-01T00:00:00Z", "2026-11-05T00:00:00Z"), now)).toBe("completed");
    expect(displayStatus(row("paused", "2026-11-01T00:00:00Z", "2026-11-05T00:00:00Z"), now)).toBe("completed");
    expect(displayStatus(row("draft", "2026-11-01T00:00:00Z", "2026-11-05T00:00:00Z"), now)).toBe("draft");
    expect(displayStatus(row("archived", "2026-11-01T00:00:00Z", null), now)).toBe("archived");
  });
  it("only an Active campaign sends — never a draft, a scheduled one, a paused one or a completed one", () => {
    expect(sendsNow(row("active", "2026-11-01T00:00:00Z", null), now)).toBe(true);
    for (const r of [row("draft", "2026-11-01T00:00:00Z", null), row("active", "2026-11-11T00:00:00Z", null), row("paused", "2026-11-01T00:00:00Z", null), row("active", "2026-11-01T00:00:00Z", "2026-11-02T00:00:00Z")]) expect(sendsNow(r, now)).toBe(false);
  });
});

describe("the engine definition", () => {
  it("is marketing, low priority, inside the local window, with the admin's copy and channels", () => {
    const def = toCampaignDef({ key: "c_try_ai_abc123", channels: ["email"], content: { v: 1, custom: true, ...VALID } })!;
    expect(def).toMatchObject({ audience: "marketing", priority: "low", localWindow: true, channels: ["email"], emailKind: "feature_tip", category: "feature_tips" });
    expect(def.copy.push.url).toBe("/ai");
    expect(def.copy.email.intro).toBe(VALID.email.body);
  });
  it("is null for a row that is not an admin campaign, a bad key or no usable channel", () => {
    expect(toCampaignDef({ key: "c_x_abc123", channels: ["push"], content: {} })).toBeNull();
    expect(toCampaignDef({ key: "Bad Key", channels: ["push"], content: { v: 1, custom: true, ...VALID } })).toBeNull();
    expect(toCampaignDef({ key: "c_x_abc123", channels: ["sms"], content: { v: 1, custom: true, ...VALID } })).toBeNull();
  });
  it("new keys fit 0322's key check", () => {
    for (const name of ["Try Frenz AI!", "   ", "ñññ", "a".repeat(200)]) expect(newCampaignKey(name)).toMatch(CAMPAIGN_KEY_RE);
  });
});

describe("lifecycle and activation rules", () => {
  it("only a draft activates; only active pauses; only paused resumes; archive is final", () => {
    expect(TRANSITIONS).toEqual({ activate: ["draft"], pause: ["active"], resume: ["paused"], archive: ["draft", "active", "paused"] });
  });
  it("the rules shown before activation: opt-in by default (no legal banner), everyone, one per 5 hours, the window", () => {
    expect(ACTIVATION_RULES.legal).toBeNull();
    expect(ACTIVATION_RULES.cap).toMatch(/5 hours/);
    expect(Object.keys(ACTIVATION_RULES)).toEqual(["consent", "legal", "age", "cap", "window", "channels"]);
  });
});
