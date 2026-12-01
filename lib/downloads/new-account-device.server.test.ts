import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/* Owner 2026-12-01: "users who created multiple accounts with one device, the second account should not follow the new account limit". */

const kv = new Map<string, string>();
vi.mock("@/lib/rate-limit", () => ({
  guestStore: {
    claim: async (k: string, v: string) => {
      if (!kv.has(k)) kv.set(k, v);
      return kv.get(k) ?? null;
    },
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("./multi-link", () => ({ getMultiLinkSettings: async () => ({}), setMultiLinkSettings: async () => {} }));
vi.mock("@/lib/monetization/plan", () => ({ getPlanLimits: async () => ({}), setPlanLimits: async () => {} }));

const { firstAccountOnDevice } = await import("./audience-limits-server");

describe("one new account per phone", () => {
  it("the first account on a phone is new; a second account on the SAME phone is not", async () => {
    kv.clear();
    expect(await firstAccountOnDevice("acct-1", "dev-A", "fp-phone-A")).toBe(true);
    expect(await firstAccountOnDevice("acct-1", "dev-A", "fp-phone-A")).toBe(true); // the same account again
    expect(await firstAccountOnDevice("acct-2", "dev-A", "fp-phone-A")).toBe(false);
  });
  it("🔴 clearing the browser (new device id, same hardware fingerprint) does not make a second account new", async () => {
    kv.clear();
    expect(await firstAccountOnDevice("acct-1", "dev-A", "fp-phone-A")).toBe(true);
    expect(await firstAccountOnDevice("acct-2", "dev-NEW", "fp-phone-A")).toBe(false);
  });
  it("stripping the signals never helps: no device id and no fingerprint = not new", async () => {
    kv.clear();
    expect(await firstAccountOnDevice("acct-9", null, null)).toBe(false);
  });
  it("a different phone is its own first", async () => {
    kv.clear();
    expect(await firstAccountOnDevice("acct-1", "dev-A", "fp-phone-A")).toBe(true);
    expect(await firstAccountOnDevice("acct-2", "dev-B", "fp-phone-B")).toBe(true);
  });
});
