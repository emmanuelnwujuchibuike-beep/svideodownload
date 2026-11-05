import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/*
  Phase 4: every admin write to a campaign — server validation, drafts-only editing, compare-and-set (two admins can
  never both win), explicit activation, and the audit that must be written before anything changes.
*/

let db: FakeDb;
const audits: { action?: string; targetId: string }[] = [];
const audit = { ok: true };
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/platform/config-audit", () => ({
  recordConfigChangeStrict: async (i: { action?: string; targetId: string }) => (audit.ok && audits.push(i), audit.ok),
}));

const { createDraft, updateDraft, transition, listCampaigns } = await import("./store");

const ADMIN = "a0000000-0000-4000-8000-00000000000a";
const VALID = {
  name: "Try Frenz AI",
  description: "",
  type: "feature_tips",
  audience: "not_explored",
  channels: ["push", "email"],
  email: { subject: "Make a video from a photo", heading: "Your photo, moving", body: "Frenz AI turns one photo into a short video.", ctaLabel: "Try it", ctaPath: "/ai", image: null },
  push: { title: "Try Frenz AI", body: "Turn a photo into a video.", url: "/ai" },
  startsAt: "2026-11-04T09:00:00.000Z",
  endsAt: null,
};
const NOW = new Date("2026-11-03T12:00:00Z");
const c = () => db.client() as never;
const rows = () => db.tables.notification_campaigns!;

beforeEach(() => {
  db = fakeDb({ notification_campaigns: [] });
  db.unique.notification_campaigns = [["key"]];
  audits.length = 0;
  audit.ok = true;
});

async function draft() {
  const r = await createDraft(VALID, ADMIN, c(), NOW);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

describe("creating", () => {
  it("creates a DRAFT — never active — audited, with the admin's content", async () => {
    const v = await draft();
    expect(v.status).toBe("draft");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ status: "draft", channels: ["push", "email"], created_by: ADMIN, local_window_start: 10, local_window_end: 20 });
    expect(audits.map((a) => a.action)).toEqual(["campaign.create"]);
  });

  it("an invalid campaign writes nothing", async () => {
    const r = await createDraft({ ...VALID, push: { ...VALID.push, url: "https://evil.example" } }, ADMIN, c(), NOW);
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(rows()).toHaveLength(0);
  });

  it("🔴 an audit that cannot be written means no change", async () => {
    audit.ok = false;
    expect(await createDraft(VALID, ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 503 });
    expect(rows()).toHaveLength(0);
  });
});

describe("editing — drafts only, compare-and-set", () => {
  it("edits a draft opened at its current version", async () => {
    const v = await draft();
    const r = await updateDraft(v.key, { ...VALID, name: "Renamed" }, v.updatedAt, ADMIN, c(), NOW);
    expect(r.ok && r.value.name).toBe("Renamed");
  });

  it("🔴 two admins: the second edit, made against the old version, is refused (409) and changes nothing", async () => {
    const v = await draft();
    expect((await updateDraft(v.key, { ...VALID, name: "First" }, v.updatedAt, ADMIN, c(), new Date(NOW.getTime() + 1000))).ok).toBe(true);
    expect(await updateDraft(v.key, { ...VALID, name: "Second" }, v.updatedAt, ADMIN, c(), new Date(NOW.getTime() + 2000))).toMatchObject({ ok: false, status: 409 });
    expect((rows()[0]!.content as { name: string }).name).toBe("First");
  });

  it("an active campaign cannot be edited; a built-in campaign's copy cannot be edited", async () => {
    const v = await draft();
    const a = await transition(v.key, "activate", { expectedUpdatedAt: v.updatedAt, confirm: true }, ADMIN, c(), NOW);
    expect(a.ok).toBe(true);
    expect(await updateDraft(v.key, VALID, a.ok ? a.value.updatedAt : "", ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 409 });
    expect(await updateDraft("come_back_2d", VALID, "x", ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("activation and the lifecycle", () => {
  it("🔴 activation without the explicit confirmation is refused and changes nothing", async () => {
    const v = await draft();
    expect(await transition(v.key, "activate", { expectedUpdatedAt: v.updatedAt }, ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 400 });
    expect(await transition(v.key, "activate", { expectedUpdatedAt: v.updatedAt, confirm: "yes" }, ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 400 });
    expect(rows()[0]!.status).toBe("draft");
  });

  it("draft → active (scheduled before its start) → paused → active → archived; each step audited", async () => {
    const v = await draft();
    let r = await transition(v.key, "activate", { expectedUpdatedAt: v.updatedAt, confirm: true }, ADMIN, c(), NOW);
    expect(r.ok && r.value.status).toBe("scheduled");
    expect(rows()[0]!.activated_at).toBe(NOW.toISOString());
    for (const [action, stored] of [["pause", "paused"], ["resume", "active"], ["archive", "archived"]] as const) {
      const at: string | null = r.ok ? r.value.updatedAt : null;
      r = await transition(v.key, action, { expectedUpdatedAt: at }, ADMIN, c(), new Date(NOW.getTime() + 1000));
      expect(r.ok && r.value.stored).toBe(stored);
    }
    expect(audits.map((a) => a.action)).toEqual(["campaign.create", "campaign.activate", "campaign.pause", "campaign.resume", "campaign.archive"]);
  });

  it("refuses moves the lifecycle does not allow, and a campaign whose end has passed", async () => {
    const v = await draft();
    expect(await transition(v.key, "pause", { expectedUpdatedAt: v.updatedAt }, ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 409 });
    expect(await transition(v.key, "resume", { expectedUpdatedAt: v.updatedAt }, ADMIN, c(), NOW)).toMatchObject({ ok: false, status: 409 });
    const ended = await createDraft({ ...VALID, name: "Ended", endsAt: "2026-11-05T00:00:00.000Z" }, ADMIN, c(), NOW);
    if (!ended.ok) throw new Error("setup");
    expect(await transition(ended.value.key, "activate", { expectedUpdatedAt: ended.value.updatedAt, confirm: true }, ADMIN, c(), new Date("2026-11-06T00:00:00Z"))).toMatchObject({ ok: false, status: 409 });
  });

  it("🔴 two admins activating and archiving at once: only the one holding the current version wins", async () => {
    const v = await draft();
    const first = await transition(v.key, "archive", { expectedUpdatedAt: v.updatedAt }, ADMIN, c(), new Date(NOW.getTime() + 1000));
    const second = await transition(v.key, "activate", { expectedUpdatedAt: v.updatedAt, confirm: true }, ADMIN, c(), new Date(NOW.getTime() + 2000));
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(rows()[0]!.status).toBe("archived");
  });

  it("a built-in campaign with no row is listed as a draft, and activating it creates its row first", async () => {
    const list = await listCampaigns(c(), NOW);
    expect(list.ok && list.value.find((x) => x.key === "chat_reminder_48h")?.status).toBe("draft");
    const r = await transition("chat_reminder_48h", "activate", { expectedUpdatedAt: null, confirm: true }, ADMIN, c(), NOW);
    expect(r.ok && r.value.stored).toBe("active");
    expect(rows().find((x) => x.key === "chat_reminder_48h")!.status).toBe("active");
  });
});
