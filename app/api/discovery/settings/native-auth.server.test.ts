import { beforeEach, describe, expect, it, vi } from "vitest";

/* Settings → Discovery in the app: GET reads the member's own settings with the app's Bearer sign-in. */
let user: { id: string } | null = null;
vi.mock("@/lib/supabase/request-client", () => ({ getRequestSupabase: vi.fn(async () => ({ supabase: {}, user, via: "bearer" })) }));
const read = vi.fn(async (id: string) => ({ discoverable: true, fields: id === "u1" ? ["headline", "city"] : [], directoryListed: false }));
vi.mock("@/lib/social/discovery-settings", () => ({ getDiscoverySettings: (id: string) => read(id) }));

import { GET } from "./route";

const req = () => new Request("https://www.frenzsave.com/api/discovery/settings", { headers: { Authorization: "Bearer jwt-app" } });

beforeEach(() => {
  user = null;
  read.mockClear();
});

describe("discovery settings for the app", () => {
  it("401s with no member and reads nothing", async () => {
    expect((await GET(req())).status).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });
  it("reads the Bearer member's own settings", async () => {
    user = { id: "u1" };
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(read).toHaveBeenCalledWith("u1");
    expect(((await res.json()) as { settings: { fields: string[] } }).settings.fields).toEqual(["headline", "city"]);
  });
});
