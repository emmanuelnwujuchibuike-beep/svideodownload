import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  Owner 2026-12-01: "free users who reached the limit on an account and create another account with the same phone still
  share the same used limit" — and "make sure the free limit doesn't affect Pro or Business in any way".
  The real checkDownloadQuota; the counters, the plan and the limits are scripted.
*/
const day = new Map<string, number>();
const week = new Map<string, number>();
const receipts = new Set<string>();
vi.mock("@/lib/rate-limit", () => ({
  guestStore: null,
  alreadyCounted: async (r: string) => receipts.has(r),
  withinRides: async () => true,
  peekDaily: async (k: string) => day.get(k) ?? 0,
  peekWeekly: async (k: string) => week.get(k) ?? 0,
  countWeekly: async (k: string) => week.set(k, (week.get(k) ?? 0) + 1).get(k)!,
  consumeDaily: async (k: string, limit: number, receipt?: string) => {
    const used = (day.get(k) ?? 0) + 1;
    day.set(k, used);
    const allowed = limit <= 0 || used <= limit;
    if (allowed && receipt) receipts.add(receipt);
    return { allowed, used, limit, remaining: Math.max(0, limit - used) };
  },
}));
const plans: Record<string, "free" | "pro" | "business"> = {};
vi.mock("@/lib/monetization/plan", () => ({
  getUserPlan: async (id: string | null) => (id ? (plans[id] ?? "free") : "free"),
  getPlanLimits: async () => ({ free: { dailyDownloads: 3 }, pro: { dailyDownloads: 1000 }, business: { dailyDownloads: 5000 } }),
}));
let weekly: number | null = null;
vi.mock("@/lib/downloads/audience-limits-server", () => ({ freeLimitsFor: async () => ({ downloads: 3, batches: 2, sources: 3, weeklyDownloads: weekly }) }));
vi.mock("@/lib/downloads/batch-items-server", () => ({ getBatchItemCaps: async () => ({ free: 20, pro: null, business: null }), batchItemCapFor: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));
vi.mock("@/lib/worker", () => ({ WORKER_SECRET: "" }));

const { checkDownloadQuota } = await import("./download-quota");
const req = () => new Request("https://frenzsave.com/api/download", { headers: { "cf-ipcountry": "NG" } });
let n = 0;
/** one new download (a fresh link) by this account on this phone */
const download = (userId: string, device: string | null, fingerprint: string | null) =>
  checkDownloadQuota(req(), "1.2.3.4", null, null, `https://tiktok.com/v/${++n}|f|video`, userId, device, fingerprint);

beforeEach(() => {
  day.clear();
  week.clear();
  receipts.clear();
  weekly = null;
  for (const k of Object.keys(plans)) delete plans[k];
});

describe("🔴 one count per phone for free accounts", () => {
  it("a second free account on the same phone starts where the first stopped — refused at once", async () => {
    for (let i = 0; i < 3; i++) expect((await download("acct-1", "dev-A", "fp-A")).allowed).toBe(true);
    expect((await download("acct-1", "dev-A", "fp-A")).allowed).toBe(false);
    const second = await download("acct-2", "dev-A", "fp-A");
    expect(second).toMatchObject({ allowed: false, shared: true, period: "day" });
  });
  it("clearing the browser (a new device id, the same hardware fingerprint) does not reset it", async () => {
    for (let i = 0; i < 3; i++) await download("acct-1", "dev-A", "fp-A");
    expect(await download("acct-2", "dev-NEW", "fp-A")).toMatchObject({ allowed: false, shared: true });
  });
  it("the weekly limit is shared the same way", async () => {
    weekly = 2;
    for (let i = 0; i < 2; i++) expect((await download("acct-1", "dev-A", "fp-A")).allowed).toBe(true);
    expect(await download("acct-2", "dev-A", "fp-A")).toMatchObject({ allowed: false, shared: true, period: "week" });
  });
  it("a different phone is not affected", async () => {
    for (let i = 0; i < 3; i++) await download("acct-1", "dev-A", "fp-A");
    expect((await download("acct-2", "dev-B", "fp-B")).allowed).toBe(true);
  });
});

describe("🔴 the free limits never touch Pro or Business", () => {
  it("a Pro / Business account on a phone whose free count is spent downloads freely, on its own plan's number", async () => {
    for (let i = 0; i < 3; i++) await download("acct-1", "dev-A", "fp-A"); // the free account spent the phone's count
    plans["pro-1"] = "pro";
    plans["biz-1"] = "business";
    const pro = await download("pro-1", "dev-A", "fp-A");
    const biz = await download("biz-1", "dev-A", "fp-A");
    expect(pro).toMatchObject({ allowed: true, plan: "pro", limit: 1000 });
    expect(biz).toMatchObject({ allowed: true, plan: "business", limit: 5000 });
    expect(pro.shared).toBeUndefined();
  });
  it("Pro / Business downloads never count against the phone (a free account after them is not charged for them)", async () => {
    plans["pro-1"] = "pro";
    for (let i = 0; i < 10; i++) await download("pro-1", "dev-A", "fp-A");
    expect([...day.keys()].some((k) => k.startsWith("dl:phone"))).toBe(false);
    expect((await download("acct-1", "dev-A", "fp-A")).allowed).toBe(true);
  });
  it("no weekly limit ever applies to a paid plan", async () => {
    weekly = 1;
    plans["pro-1"] = "pro";
    for (let i = 0; i < 5; i++) expect((await download("pro-1", "dev-A", "fp-A")).allowed).toBe(true);
  });
});
