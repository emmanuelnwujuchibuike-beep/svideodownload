import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  Owner 2026-12-01: limit hits in Admin → Live activity with the FULL picture — who, when, where, the link, times retried,
  device information and all — and a push to the admins.
*/

const events: { type: string; userId: unknown; metadata: Record<string, unknown> }[] = [];
const pushes: { to: string; title: string; body: string; url: string }[] = [];
vi.mock("@/lib/push/web-push", () => ({ sendPushToUser: async (to: string, p: { title: string; body: string; url: string }) => void pushes.push({ to, ...p }) }));
const emails: { subject: string; html: string }[] = [];
vi.mock("@/lib/notify", () => ({ sendAdminEmail: async (subject: string, html: string) => void emails.push({ subject, html }), alertEmailHtml: (o: { heading: string; rows?: { label: string; value: string }[] }) => [o.heading, ...(o.rows ?? []).map((r) => r.label + ": " + r.value)].join(" | ") }));
vi.mock("@/lib/support/chat", () => ({ resolveAdminUserIds: async () => ["admin-1", "admin-2"] }));
const locks = new Set<string>();
const DETAILS = { model: "SM-A515F", platform: "Android", platformVersion: "13", standalone: true, screen: "412x915", memoryGb: 4 };

function chain(result: () => unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "contains", "order", "limit"]) q[m] = () => q;
  q.maybeSingle = async () => result();
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok);
  return q;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "emma@example.com", created_at: "2026-11-20T10:00:00.000Z" } } }) } },
    from: (t: string) => ({
      insert: async (row: { key?: string; type?: string; user_id?: unknown; metadata?: Record<string, unknown> }) => {
        if (t === "events") {
          events.push({ type: row.type!, userId: row.user_id, metadata: row.metadata ?? {} });
          return { error: null };
        }
        if (t !== "admin_alerts") return { error: null };
        if (locks.has(row.key!)) return { error: { code: "23505" } };
        locks.add(row.key!);
        return { error: null };
      },
      select: (_cols: string, opts?: { count?: string }) => {
        if (t === "events" && opts?.count) {
          // earlier refusals today for the same person + limit
          return chain(() => ({ count: events.length, error: null }));
        }
        if (t === "visitor_devices") return chain(() => ({ data: { details: DETAILS, network: { effectiveType: "4g" } } }));
        return chain(() => ({ data: { handle: "emma", display_name: "Emma" } }));
      },
    }),
  }),
}));

const { recordLimitHit } = await import("./limit-alerts");
const UA = "Mozilla/5.0 (Linux; Android 13; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const hit = {
  userId: "u1",
  plan: "free",
  period: "day" as const,
  limit: 3,
  link: "https://www.tiktok.com/@a/video/123?x=1",
  country: "NG",
  device: "dev-1",
  fingerprint: "fp-1",
  ipCountry: "US",
  region: "LA",
  city: "Lagos",
  vpnSuspected: true,
  timeZone: "Africa/Lagos",
  ip: "102.89.1.2",
  userAgent: UA,
};

beforeEach(() => {
  events.length = 0;
  pushes.length = 0;
  emails.length = 0;
  locks.clear();
});

describe("a download-limit hit in Live activity", () => {
  it("carries who, when, where, the full link, the attempt and the device", async () => {
    await recordLimitHit(hit);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "download_limit_hit", userId: "u1" });
    expect(events[0]!.metadata).toMatchObject({
      period: "day",
      limit: 3,
      link: "tiktok.com/@a/video/123",
      full_link: "https://www.tiktok.com/@a/video/123?x=1",
      attempt_today: 1,
      audience: "member",
      plan: "free",
      member: "Emma (@emma)",
      email: "emma@example.com",
      account_created: "2026-11-20T10:00:00.000Z",
      country: "NG",
      ip_country: "US",
      region: "LA",
      city: "Lagos",
      vpn_suspected: true,
      time_zone: "Africa/Lagos",
      ip: "102.89.1.2",
      device_id: "dev-1",
      fingerprint: "fp-1",
      user_agent: UA,
      device_details: DETAILS,
      network: { effectiveType: "4g" },
    });
    expect(String(events[0]!.metadata.device)).toContain("SM-A515F");
    expect(String(events[0]!.metadata.device)).toContain("Chrome on Android");
    expect(String(events[0]!.metadata.device)).toContain("installed app");
    expect(String(events[0]!.metadata.device_time)).toContain("(Africa/Lagos)");
  });
  it("counts the retries: the second refusal today is attempt 2", async () => {
    await recordLimitHit(hit);
    await recordLimitHit(hit);
    expect(events.map((e) => e.metadata.attempt_today)).toEqual([1, 2]);
  });
});

describe("the admin push", () => {
  it("names the member, email, the limit, the link, the place, VPN and the device", async () => {
    await recordLimitHit({ ...hit, shared: true });
    expect(pushes.map((p) => p.to)).toEqual(["admin-1", "admin-2"]);
    // owner 12-01: the title names the person and the limit — never "upgrade prompt"
    expect(pushes[0]!.title).toBe("Emma (@emma) hit daily limit");
    const body = pushes[0]!.body;
    expect(body).toContain("Emma (@emma) · emma@example.com · Free · daily limit (3)");
    expect(body).toContain("Shared with another account on this phone");
    expect(body).toContain("tiktok.com/@a/video/123");
    expect(body).toContain("Lagos, LA, NG");
    expect(body).toContain("VPN suspected (IP in US)");
    expect(body).toContain("SM-A515F");
    expect(pushes[0]!.url).toBe("/admin#activity");
  });
  it("emails the admins once, same title, with the details (escaped)", async () => {
    await recordLimitHit({ ...hit, period: "week", link: "https://x.com/a?<b>" });
    expect(emails).toHaveLength(1);
    expect(emails[0]!.subject).toBe("Emma (@emma) hit weekly limit");
    expect(emails[0]!.html).toContain("Email: emma@example.com");
    expect(emails[0]!.html).toContain("Device: ");
    expect(emails[0]!.html).toContain("&lt;b&gt;");
    expect(emails[0]!.html).not.toContain("<b>");
  });
  it("🔴 once per person per limit per day — every hit is still in Live activity", async () => {
    await recordLimitHit(hit);
    await recordLimitHit(hit);
    await recordLimitHit({ ...hit, period: "week" });
    expect(events).toHaveLength(3);
    expect(pushes).toHaveLength(4); // the day once + the week once, to two admins
    expect(emails).toHaveLength(2);
  });
  it("a guest is named as a guest", async () => {
    await recordLimitHit({ ...hit, userId: null, period: "sign_in", limit: null });
    expect(events[0]!.metadata).toMatchObject({ audience: "guest", period: "sign_in", member: null });
    expect(pushes[0]!.body).toContain("A guest · Free · guest download — asked to sign in");
    expect(pushes[0]!.title).toBe("A guest hit daily limit");
  });
});
