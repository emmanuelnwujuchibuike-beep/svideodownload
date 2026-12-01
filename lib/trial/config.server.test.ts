import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/* A fake service-role client: the settings row, every write, every rpc. */
const state: { settings: unknown; upserts: unknown[]; audits: Record<string, unknown>[]; rpcs: { name: string; args: Record<string, unknown> }[]; readError: boolean } = { settings: null, upserts: [], audits: [], rpcs: [], readError: false };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => (state.readError ? { data: null, error: { code: "X" } } : { data: state.settings === null ? null : { value: state.settings }, error: null }) }) }),
      upsert: async (row: { value: unknown }) => {
        state.upserts.push(row);
        state.settings = row.value;
        return { error: null };
      },
      insert: async (row: Record<string, unknown>) => {
        if (table === "config_audit_log") state.audits.push(row);
        return { error: null };
      },
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcs.push({ name, args });
      return { data: { ok: true, moved: 2 }, error: null };
    },
  }),
}));

const { PRO_TRIAL_CONFIG_DEFAULTS, PRO_TRIAL_NOTIFY_KINDS, SUPPORTED_TRIAL_MARKETS, SUSPICIOUS_TRIAL_RULES, mergeProTrialConfig, validateProTrialConfig } = await import("./config-rules");
const { getProTrialConfig, resetProTrialConfigCache, saveProTrialConfig } = await import("./config");

beforeEach(() => {
  state.settings = null;
  state.upserts = [];
  state.audits = [];
  state.rpcs = [];
  state.readError = false;
  resetProTrialConfigCache();
});

describe("the defaults (owner-approved 2026-11-30)", () => {
  it("off, 3 days, $0.10 at ₦2,000 (= ₦200), Nigeria only, every admin alert on", () => {
    expect(PRO_TRIAL_CONFIG_DEFAULTS).toMatchObject({ enabled: false, durationDays: 3, feeUsdCents: 10, ngnPerUsd: 2000, markets: ["NG"] });
    expect(Object.values(PRO_TRIAL_CONFIG_DEFAULTS.notify).every(Boolean)).toBe(true);
    expect(PRO_TRIAL_NOTIFY_KINDS).toHaveLength(9);
    const v = validateProTrialConfig(mergeProTrialConfig(null));
    expect(v.ok && v.fee).toEqual({ amountMinor: 20_000, currency: "NGN" });
  });
  it("D2: only Nigeria can be switched on; D6 thresholds are isolated constants", () => {
    expect([...SUPPORTED_TRIAL_MARKETS]).toEqual(["NG"]);
    expect(SUSPICIOUS_TRIAL_RULES).toEqual({ accountFailures: 3, accountWindowHours: 24, cardAccounts: 3, cardWindowDays: 7 });
  });
  it("with nothing stored, the trial reads as OFF", async () => {
    expect((await getProTrialConfig()).enabled).toBe(false);
  });
});

describe("🔴 validation refuses — never rounds or clamps", () => {
  const base = () => mergeProTrialConfig(null);
  const bad = (patch: Record<string, unknown>) => validateProTrialConfig(mergeProTrialConfig(null, patch));
  it("duration: whole days 1–30 only", () => {
    expect(bad({ durationDays: 1 }).ok).toBe(true);
    expect(bad({ durationDays: 30 }).ok).toBe(true);
    for (const d of [0, 31, 2.5, "3", null]) expect(bad({ durationDays: d }).ok, String(d)).toBe(false);
  });
  it("fee and rate: whole cents, bounds, whole kobo, ≥ ₦50", () => {
    expect(bad({ feeUsdCents: 10.5 }).ok).toBe(false);
    expect(bad({ feeUsdCents: 0 }).ok).toBe(false);
    expect(bad({ ngnPerUsd: 0 }).ok).toBe(false);
    const r = bad({ feeUsdCents: 13, ngnPerUsd: 1537.5 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.join(" ")).toMatch(/whole kobo/);
    expect(bad({ feeUsdCents: 2, ngnPerUsd: 1500 }).ok).toBe(false);
    expect(bad({ ngnPerUsd: "2000" }).ok).toBe(false);
  });
  it("owner 12-01: the trial countries are the admin's own — any real two-letter code; junk, duplicates and an empty list refused", () => {
    expect(bad({ markets: ["NG", "GH"] }).ok).toBe(true);
    expect(bad({ markets: ["US"] }).ok).toBe(true);
    expect(bad({ markets: ["Nigeria"] }).ok).toBe(false);
    expect(bad({ markets: ["ng"] }).ok).toBe(false);
    expect(bad({ markets: ["NG", "NG"] }).ok).toBe(false);
    expect(bad({ markets: [] }).ok).toBe(false);
  });
  it("owner 12-01: the admin CAN switch the trial on for everyone (no code lock)", () => {
    expect(bad({ enabled: true }).ok).toBe(true);
    expect(bad({ enabled: false }).ok).toBe(true);
  });
  it("🔴 the pilot: account ids only, at most 3, never switched on empty", () => {
    const id = "6f1f8a8e-2c3b-4c5d-8e9f-0a1b2c3d4e5f";
    expect(bad({ pilot: { enabled: true, userIds: [id] } }).ok).toBe(true);
    expect(bad({ pilot: { enabled: true, userIds: [] } }).ok).toBe(false);
    expect(bad({ pilot: { enabled: false, userIds: ["owner@example.com"] } }).ok).toBe(false);
    expect(bad({ pilot: { enabled: false, userIds: [id, id] } }).ok).toBe(false);
    expect(bad({ pilot: { enabled: false, userIds: [1, 2] } }).ok).toBe(false);
    const four = [1, 2, 3, 4].map((n) => id.slice(0, -1) + n);
    expect(bad({ pilot: { enabled: false, userIds: four } }).ok).toBe(false);
    expect(bad({ pilot: "on" }).ok).toBe(false);
  });
  it("the pilot switch works without the global switch (independent)", () => {
    const id = "6f1f8a8e-2c3b-4c5d-8e9f-0a1b2c3d4e5f";
    const r = bad({ pilot: { enabled: true, userIds: [id] } });
    expect(r.ok && r.config.enabled).toBe(false);
    expect(r.ok && r.config.pilot).toEqual({ enabled: true, userIds: [id] });
  });
  it("types: enabled must be a boolean, notify switches booleans with known names", () => {
    expect(bad({ enabled: "yes" }).ok).toBe(false);
    expect(bad({ notify: { activated: "no" } }).ok).toBe(false);
    expect(bad({ notify: { made_up: true } }).ok).toBe(false);
    expect(validateProTrialConfig(base()).ok).toBe(true);
    expect(validateProTrialConfig("nope").ok).toBe(false);
  });
});

describe("the stored configuration (server)", () => {
  it("a stored row that no longer validates reads as the defaults with the trial OFF", async () => {
    state.settings = { enabled: true, durationDays: 99 };
    expect((await getProTrialConfig()).enabled).toBe(false);
  });
  it("an unreadable settings table reads as OFF", async () => {
    state.readError = true;
    expect((await getProTrialConfig()).enabled).toBe(false);
  });
  it("a valid save is written, audited with before and after, and does NOT re-date trials when the duration is unchanged", async () => {
    const out = await saveProTrialConfig({ feeUsdCents: 20, ngnPerUsd: 1500 }, "admin-1");
    expect(out.ok).toBe(true);
    expect(state.upserts).toHaveLength(1);
    expect(state.audits).toEqual([expect.objectContaining({ actor_id: "admin-1", surface: "pro_trial", target_id: "pro_trial", action: "update", before: null, after: expect.objectContaining({ enabled: false, durationDays: 3, feeUsdCents: 20 }) })]);
    expect(state.rpcs).toHaveLength(0);
  });
  it("🔴 D1: a duration change re-dates running trials through set_pro_trial_duration in the same save", async () => {
    state.settings = { ...mergeProTrialConfig(null) };
    const out = await saveProTrialConfig({ durationDays: 5 }, "admin-1");
    expect(out.ok && out.movedTrials).toBe(2);
    expect(state.rpcs).toEqual([{ name: "set_pro_trial_duration", args: { p_days: 5, p_changed_at: expect.any(String) } }]);
  });
  it("an invalid save writes NOTHING and is not audited", async () => {
    const out = await saveProTrialConfig({ feeUsdCents: 13, ngnPerUsd: 1537.5 }, "admin-1");
    expect(out.ok).toBe(false);
    expect(!out.ok && out.status).toBe(400);
    expect(state.upserts).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.rpcs).toHaveLength(0);
  });
  it("a save merges onto the stored row (an omitted key keeps its stored value)", async () => {
    state.settings = { ...mergeProTrialConfig(null), feeUsdCents: 20, ngnPerUsd: 1500 };
    await saveProTrialConfig({ durationDays: 4 }, "admin-1");
    expect(state.settings).toMatchObject({ durationDays: 4, feeUsdCents: 20, ngnPerUsd: 1500 });
  });
});
