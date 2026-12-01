import { describe, expect, it, vi } from "vitest";

/* Owner 2026-12-01: "make signed in users land in profile page not feed page" — /me opens the member's own profile. */

let user: { id: string } | null = null;
let handle: string | null = null;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: handle === null ? null : { handle } }) }) }) }),
  }),
}));

const { GET } = await import("./route");
const go = async () => new URL((await GET(new Request("https://frenzsave.com/me"))).headers.get("location") ?? "").pathname;

describe("/me — the member's own profile", () => {
  it("signed in with a handle → their profile", async () => {
    user = { id: "u1" };
    handle = "emma";
    expect(await go()).not.toBe("/home");
    expect(await go()).toMatch(/emma/);
  });
  it("signed in, no handle yet → onboarding", async () => {
    user = { id: "u1" };
    handle = null;
    expect(await go()).toBe("/welcome");
  });
  it("signed out → the signed-out Profile tab", async () => {
    user = null;
    expect(await go()).toBe("/profile");
  });
  it("sign-in and onboarding land here by default, never the feed", async () => {
    const { safeNext } = await import("@/lib/auth/safe-next");
    expect(safeNext(undefined)).toBe("/me");
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("features/onboarding/welcome-setup.tsx", "utf8")).toContain('window.location.assign("/me");');
    expect(readFileSync("app/welcome/page.tsx", "utf8")).toContain('redirect("/me")');
  });
});
