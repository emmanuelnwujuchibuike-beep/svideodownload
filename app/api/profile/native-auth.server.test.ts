import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  PATCH /api/profile must accept the native app's Bearer token (via getRequestSupabase), not only the
  website cookie — otherwise Edit profile in the app answers "Sign in required." for a signed-in member.
*/
const update = vi.fn(() => ({ eq: async () => ({ error: null }) }));
const fromProfiles = () => ({
  update,
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { handle: "danpaul" } }) }) }),
});
const ctx = { user: { id: "u1" } as { id: string } | null };
vi.mock("@/lib/supabase/request-client", () => ({
  getRequestSupabase: async () => ({ supabase: { from: fromProfiles }, user: ctx.user, via: "bearer" }),
}));
vi.mock("@/lib/social/profile", async (orig) => ({ ...(await orig<object>()), forgetPublicProfile: async () => undefined }));

const { PATCH } = await import("./route");
const call = (body: unknown) =>
  PATCH(new Request("https://x/api/profile", { method: "PATCH", headers: { Authorization: "Bearer t", "content-type": "application/json" }, body: JSON.stringify(body) }));

describe("PATCH /api/profile from the native app", () => {
  beforeEach(() => update.mockClear());

  it("saves the name and bio for a Bearer-signed member", async () => {
    const res = await call({ display_name: "Dan Paul", bio: "Hello" });
    expect(res.status).toBe(200);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ display_name: "Dan Paul", bio: "Hello" }));
  });

  it("refuses without a session", async () => {
    ctx.user = null;
    const res = await call({ bio: "x" });
    ctx.user = { id: "u1" };
    expect(res.status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });
});
