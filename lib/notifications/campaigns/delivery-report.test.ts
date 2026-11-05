import { describe, expect, it, vi } from "vitest";

import { fakeDb } from "@/lib/testing/fake-supabase";

vi.mock("server-only", () => ({}));
const { campaignDeliveryReport, summarise } = await import("./delivery-report");

/* The campaign delivery report (Phase 3): aggregates from the ledger, no member data in the output. */

const row = (o: Record<string, unknown>) => ({ campaign_key: "chat_reminder_48h", channel: "push", status: "sent", reason: null, attempts: 1, clicked_at: null, created_at: "2026-11-03T10:00:00Z", ...o });

describe("summarise", () => {
  it("counts per campaign × channel, reasons for skips and failures, retries, clicks and the click rate", () => {
    const lines = summarise([
      row({}),
      row({ attempts: 2 }),
      row({ status: "skipped", reason: "held" }),
      row({ status: "failed", reason: "push_rejected", attempts: 3 }),
      row({ channel: "email", clicked_at: "2026-11-03T11:00:00Z", created_at: "2026-11-03T09:00:00Z" }),
      row({ channel: "email", status: "skipped", reason: "member_choice" }),
    ] as never);
    expect(lines).toHaveLength(2);
    const email = lines.find((l) => l.channel === "email")!;
    const push = lines.find((l) => l.channel === "push")!;
    expect(push.counts).toEqual({ pending: 0, sending: 0, sent: 2, skipped: 1, failed: 1 });
    expect(push.reasons).toEqual({ held: 1, push_rejected: 1 });
    expect(push.retries).toBe(3); // 1 (sent on its 2nd try) + 2 (failed after 3)
    expect(email).toMatchObject({ clicked: 1, clickRate: 1, firstAt: "2026-11-03T09:00:00Z" });
  });

  it("nothing sent: a click rate of 0, never a division by zero", () => {
    expect(summarise([row({ status: "skipped", reason: "held" })] as never)[0]!.clickRate).toBe(0);
  });
});

describe("campaignDeliveryReport", () => {
  it("reads only aggregates — no member id, address or conversation in the output", async () => {
    const db = fakeDb({ notification_campaign_sends: [{ ...row({}), user_id: "member-secret-id", ref: "conversation-secret-id" }] });
    const r = await campaignDeliveryReport({ since: new Date("2026-11-01T00:00:00Z"), db: db.client() as never });
    expect(r.lines).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("member-secret-id");
    expect(JSON.stringify(r)).not.toContain("conversation-secret-id");
    expect(r.partial).toBe(false);
  });

  it("a failed read says the numbers are partial rather than pretending they are complete", async () => {
    const db = fakeDb({ notification_campaign_sends: [] });
    db.failOn.notification_campaign_sends = "connection reset";
    expect((await campaignDeliveryReport({ since: new Date(0), db: db.client() as never })).partial).toBe(true);
  });
});
