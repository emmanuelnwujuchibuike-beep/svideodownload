import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => null }));

const { STALE_MS, rememberTypingSetting, typingSettingOn, updateTypingSeen } = await import("./live");

const typing = (name: string, on = true, at = 0) => [{ typing: on, at, name }];

describe("who is typing", () => {
  it("shows other members typing, never yourself", () => {
    const seen = updateTypingSeen(new Map(), { me: typing("Me"), ada: typing("Ada") }, "me", 1000);
    expect([...seen.values()].map((v) => v.name)).toEqual(["Ada"]);
  });
  it("times it on this device's clock, whatever the sender's clock says", () => {
    // Sender's clock is a day behind; a fresh event still counts.
    const seen = updateTypingSeen(new Map(), { ada: typing("Ada", true, -86_400_000) }, "me", 1000);
    expect(seen.has("ada")).toBe(true);
  });
  it("an explicit stop or leaving clears at once", () => {
    const seen = updateTypingSeen(new Map(), { ada: typing("Ada") }, "me", 1000);
    expect(updateTypingSeen(seen, { ada: typing("Ada", false) }, "me", 1100).size).toBe(0);
    expect(updateTypingSeen(seen, {}, "me", 1100).size).toBe(0);
  });
  it("a sweep forgets a silent typer after the stale window, and never refreshes one", () => {
    const seen = updateTypingSeen(new Map(), { ada: typing("Ada") }, "me", 1000);
    expect(updateTypingSeen(seen, null, "me", 1000 + STALE_MS - 1).get("ada")?.at).toBe(1000);
    expect(updateTypingSeen(seen, null, "me", 1000 + STALE_MS).size).toBe(0);
  });
  it("typing stays off until the inbox says the setting is on (Ghost Mode is never leaked)", () => {
    expect(typingSettingOn()).toBe(false);
    rememberTypingSetting(undefined);
    expect(typingSettingOn()).toBe(false);
    rememberTypingSetting(true);
    expect(typingSettingOn()).toBe(true);
    rememberTypingSetting(false);
    expect(typingSettingOn()).toBe(false);
  });
});
