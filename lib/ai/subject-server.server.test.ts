import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Frenz AI in the native app: the one place AI identity is decided accepts the app's Bearer sign-in (through
  getRequestSupabase, which also reads the website's cookie), and still refuses anyone signed out.
*/
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
let user: { id: string } | null = null;
const seen: Request[] = [];
vi.mock("@/lib/supabase/request-client", () => ({
  getRequestSupabase: vi.fn(async (req: Request) => (seen.push(req), { supabase: {}, user, via: req.headers.get("authorization") ? "bearer" : "cookie" })),
}));
// Fails the test if identity is read from the cookie-only client again (Bearer would be ignored).
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("cookie-only client used");
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: async () => ({}), from: () => ({}) }) }));

import { resolveAiSubject } from "./subject-server";

const bearer = () => new Request("https://www.frenzsave.com/api/ai/jobs", { headers: { Authorization: "Bearer jwt-app" } });

beforeEach(() => {
  user = null;
  seen.length = 0;
});

describe("AI identity", () => {
  it("is the Bearer member in the app", async () => {
    user = { id: "11111111-2222-3333-4444-555555555555" };
    const r = await resolveAiSubject(bearer(), "ai_text_to_video");
    expect(r.subject).not.toBeNull();
    expect(JSON.stringify(r.subject)).toContain(user.id);
    expect(seen[0]?.headers.get("authorization")).toBe("Bearer jwt-app");
  });
  it("is nobody when signed out (AI stays members-only)", async () => {
    const r = await resolveAiSubject(bearer(), "ai_text_to_video");
    expect(r.subject).toBeNull();
  });
});
