import { beforeEach, describe, expect, it, vi } from "vitest";

// owner, 2026-11-06: activity EMAIL is off until the member turns it on. These tests are about the engine, so their member has.
const EMAIL_ON = { onboarding: { push: true, email: true }, feature_tips: { push: true, email: true }, come_back: { push: true, email: true }, chat_reminders: { push: true, email: true } };

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 4: the sends that wait for a human, and the audience estimate that must never write.
  Pinned: an unverified send is only ever marked reviewed (never resent); only a send PROVEN not delivered, with its
  automatic retries used up, can be given one more attempt; every review is audited first; the estimate sends nothing
  and writes nothing.
*/

let db: FakeDb;
const audits: { action?: string }[] = [];
const audit = { ok: true };
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/platform/config-audit", () => ({ recordConfigChangeStrict: async (i: { action?: string }) => (audit.ok && audits.push(i), audit.ok) }));

const { listForReview, markReviewed, retryProven } = await import("./review");
const { estimateAudience } = await import("./audience");
const { MAX_ATTEMPTS } = await import("../chat-reminders");
const { toCampaignDef } = await import("./custom");

const ADMIN = "a0000000-0000-4000-8000-00000000000a";
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const row = (n: number, reason: string, attempts = MAX_ATTEMPTS, status = "failed") => ({ id: id(n), campaign_key: "c_x_abc123", user_id: "u", channel: n % 2 ? "push" : "email", ref: "", anchor: "a", status, reason, attempts, claimed_at: "2026-11-03T10:00:00.000Z", updated_at: "2026-11-03T10:20:00.000Z" });
const c = () => db.client() as never;

beforeEach(() => {
  db = fakeDb({
    notification_campaign_sends: [row(1, "stale_unverified"), row(2, "email_unverified"), row(3, "push_rejected"), row(5, "push_rejected", 1), row(7, "stale_not_delivered")],
  });
  audits.length = 0;
  audit.ok = true;
});

describe("the review queue", () => {
  it("lists unverified sends and proven failures whose retries are used up — never a member id", async () => {
    const { items } = await listForReview(c());
    expect(items.map((i) => [i.id, i.kind])).toEqual([
      [id(1), "unverified"],
      [id(2), "unverified"],
      [id(3), "proven_not_delivered"],
      [id(7), "proven_not_delivered"],
    ]);
    expect(JSON.stringify(items)).not.toContain('"u"');
  });

  it("marks an unverified send reviewed with a note, audited; it stays failed and keeps its attempt ceiling", async () => {
    expect(await markReviewed(id(1), "Checked the delivery log, nothing arrived", ADMIN, c())).toEqual({ ok: true });
    expect(db.tables.notification_campaign_sends![0]).toMatchObject({ status: "failed", reason: "stale_reviewed", attempts: MAX_ATTEMPTS });
    expect(audits.map((a) => a.action)).toEqual(["send.review"]);
  });

  it("🔴 an unverified send can NEVER be retried — it may already have arrived", async () => {
    expect(await retryProven(id(1), ADMIN, c())).toMatchObject({ ok: false, status: 409 });
    expect(await retryProven(id(2), ADMIN, c())).toMatchObject({ ok: false, status: 409 });
    expect(db.tables.notification_campaign_sends![1]).toMatchObject({ attempts: MAX_ATTEMPTS, reason: "email_unverified" });
  });

  it("a proven non-delivery gets ONE more attempt (attempts to the ceiling minus one), audited", async () => {
    expect(await retryProven(id(3), ADMIN, c())).toEqual({ ok: true });
    expect(db.tables.notification_campaign_sends![2]).toMatchObject({ status: "failed", reason: "manual_retry", attempts: MAX_ATTEMPTS - 1 });
    expect(audits.map((a) => a.action)).toEqual(["send.retry"]);
  });

  it("refuses: a proven failure with automatic retries left, a note too short, a bad id, and anything without its audit", async () => {
    expect(await retryProven(id(5), ADMIN, c())).toMatchObject({ ok: false, status: 409 });
    expect(await markReviewed(id(1), "ok", ADMIN, c())).toMatchObject({ ok: false, status: 400 });
    expect(await markReviewed("not-an-id", "a long enough note", ADMIN, c())).toMatchObject({ ok: false, status: 400 });
    audit.ok = false;
    expect(await retryProven(id(3), ADMIN, c())).toMatchObject({ ok: false, status: 503 });
    expect(db.tables.notification_campaign_sends![2]).toMatchObject({ reason: "push_rejected", attempts: MAX_ATTEMPTS });
  });
});

describe("the audience estimate", () => {
  it("counts the audience and each channel's reach — and sends nothing and writes nothing", async () => {
    const A = id(1);
    const B = id(2);
    const K = id(3);
    db = fakeDb({
      profiles: [A, B, K].map((p) => ({ id: p, created_at: "2026-09-01T00:00:00.000Z", email: "x@example.com", is_suspended: false, deletion_requested_at: null })),
      streaks: [A, B, K].map((p) => ({ user_id: p, timezone: "UTC", last_activity_date: "2026-10-30" })),
      age_checks: [
        { user_id: A, result: "adult" },
        { user_id: B, result: "adult" },
        { user_id: K, result: "minor", eligible_on: "2030-01-01" },
      ],
      notification_settings: [{ user_id: A, engagement_prefs: EMAIL_ON }, { user_id: B, marketing_email: false, engagement_prefs: EMAIL_ON }],
      push_subscriptions: [{ user_id: A }],
    });
    const def = toCampaignDef({
      key: "c_est_abc123",
      channels: ["push", "email"],
      content: { v: 1, custom: true, name: "x", description: "", type: "come_back", audience: "inactive_2d", email: { subject: "s", heading: "h", body: "b", ctaLabel: "c", ctaPath: "/home", image: null }, push: { title: "t", body: "b", url: "/home" }, startsAt: "2026-11-01T00:00:00.000Z", endsAt: null },
    })!;
    const e = await estimateAudience(c(), def, new Date("2026-11-03T12:00:00Z"));
    // 2026-11-05 (owner): no age rule — the minor (K) is in the audience like everyone else
    // 2026-11-06 (owner): activity email is off until turned on, so K (who never chose) is not an email reach: A only
    expect(e).toMatchObject({ scanned: 3, matched: 3, reachable: { push: 1, email: 1, either: 1 }, partial: false });
    expect(e.excluded).toMatchObject({ email_no_marketing_consent: 1, push_no_device: 2 });
    expect(e.excluded.minor ?? 0).toBe(0);
    expect(db.writes).toEqual([]);
  });
});
