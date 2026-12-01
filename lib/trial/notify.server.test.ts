import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const sent: { key: string; kind: string; subject: string; html: string }[] = [];
let outcome: "sent" | "duplicate" | "rejected" | "disabled" = "sent";
const pushes: { id: string; payload: { title: string; body: string } }[] = [];
vi.mock("@/lib/notify", async () => {
  const real = await vi.importActual<typeof import("@/lib/notify")>("@/lib/notify");
  return {
    alertEmailHtml: real.alertEmailHtml,
    sendAdminAlertOnce: async (key: string, kind: string, subject: string, html: string) => {
      sent.push({ key, kind, subject, html });
      return outcome;
    },
  };
});
vi.mock("@/lib/push/web-push", () => ({ sendPushToUser: async (id: string, payload: { title: string; body: string }) => void pushes.push({ id, payload }) }));
vi.mock("@/lib/support/chat", () => ({ resolveAdminUserIds: async () => ["admin-a", "admin-b"] }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { handle: "evil", display_name: "<img src=x onerror=alert(1)>" }, error: null }) }) }) }) }),
}));
const cfg = { enabled: true, durationDays: 3, feeUsdCents: 10, ngnPerUsd: 2000, markets: ["NG"], notify: { activated: true, verification_failed: true, cancelled: false, expired: true, converted: true, conversion_failed: true, renewal_failed: true, suspicious: true, chargeback: true } };
vi.mock("./config", () => ({ getProTrialConfig: async () => cfg }));

const { buildTrialReminder, notifyTrialAdmins, trialAlertKey, trialAlertRows } = await import("./notify");

beforeEach(() => {
  sent.length = 0;
  pushes.length = 0;
  outcome = "sent";
});

describe("trial admin alerts reuse the existing once-only email + admin push", () => {
  it("one key per kind and trial (plus an optional suffix) — the admin_alerts lock dedupes retries", () => {
    expect(trialAlertKey("activated", { trialId: "t1" })).toBe("pro_trial:activated:t1");
    expect(trialAlertKey("renewal_failed", { trialId: "t1", dedupeSuffix: "INV_9" })).toBe("pro_trial:renewal_failed:t1:INV_9");
  });
  it("sends through sendAdminAlertOnce, then pushes every admin — only when it WON the lock", async () => {
    expect(await notifyTrialAdmins("activated", { trialId: "t1", userId: "u1", amount: { amountMinor: 20_000, currency: "NGN" } })).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ key: "pro_trial:activated:t1", kind: "pro_trial_activated", subject: "Pro trial activated" });
    expect(pushes.map((p) => p.id)).toEqual(["admin-a", "admin-b"]);
    outcome = "duplicate";
    pushes.length = 0;
    expect(await notifyTrialAdmins("activated", { trialId: "t1", userId: "u1" })).toBe("duplicate");
    expect(pushes).toHaveLength(0);
  });
  it("a kind switched off in the Pro free trial tab sends nothing", async () => {
    expect(await notifyTrialAdmins("cancelled", { trialId: "t1", userId: "u1" })).toBe("off");
    expect(sent).toHaveLength(0);
  });
  it("🔒 escapes the member's own text and carries only whitelisted fields", async () => {
    await notifyTrialAdmins("verification_failed", { trialId: "t1", userId: "u1", reason: "not_reusable", cardLast4: "4081", cardBrand: "visa" });
    expect(sent[0]!.html).not.toContain("<img");
    expect(sent[0]!.html).toContain("&lt;img");
    const rows = trialAlertRows({ trialId: "t1", userId: "u1", reference: "frenz_trial_x", cardLast4: "4081", cardBrand: "visa" }, "M");
    expect(rows.map((r) => r.label)).toEqual(["Member", "Card", "Reference", "Trial"]);
    expect(rows.find((r) => r.label === "Card")?.value).toBe("visa •••• 4081");
  });
  it("teeth: the facts type has no credential field (a credential cannot even be passed in)", async () => {
    const src = (await import("node:fs")).readFileSync((await import("node:path")).join(process.cwd(), "lib/trial/notify.ts"), "utf8");
    const facts = src.slice(src.indexOf("export interface TrialAlertFacts"), src.indexOf("}", src.indexOf("export interface TrialAlertFacts")));
    expect(facts).not.toMatch(/authorization|token|signature|email|cvv|pan\b/i);
  });
  it("never throws into its caller", async () => {
    outcome = "rejected";
    await expect(notifyTrialAdmins("expired", { trialId: "t1", userId: "u1" })).resolves.toBe("rejected");
  });
});

describe("the member reminder (D8)", () => {
  it("states the actual amount, currency, interval and date, and never promises the charge will go through", () => {
    const r = buildTrialReminder({ planName: "Pro", chargeAt: "2026-12-04T12:00:00Z", subscription: { amountMinor: 150_000, currency: "NGN" }, interval: "monthly", timeZone: "UTC" });
    const text = r.lines.join(" ");
    expect(r.subject).toBe("Your Pro trial ends tomorrow");
    expect(text).toContain("₦1,500");
    expect(text).toContain("₦1,500/month (monthly)");
    expect(text).toContain("Fri, Dec 4, 2026, 12:00 PM");
    expect(text).toContain("one-time code or a 3-D Secure check");
    expect(text).toContain("may not go through on its own");
    expect(text).not.toMatch(/will be charged automatically|guarantee/i);
  });
  it("owner 12-01: it is SENT — only through the member notices (lib/trial/member-notify.ts), nowhere else", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name) && fs.readFileSync(p, "utf8").includes("buildTrialReminder")) hits.push(path.relative(process.cwd(), p).replace(/\\/g, "/"));
      }
    };
    for (const d of ["app", "features", "lib", "components"]) walk(path.join(process.cwd(), d));
    expect(hits.sort()).toEqual(["lib/trial/member-notify.ts", "lib/trial/notify.server.test.ts", "lib/trial/notify.ts"]);
  }, 30_000); // walks the whole repo: slow on a busy machine, never wrong
});
