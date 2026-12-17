import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  getRequestSupabase: the native app's Bearer token gets a client that carries THAT token
  (so RLS sees the same auth.uid() as the cookie client), and anything else falls back to
  the web's cookie session exactly as before.
*/

const created: { url: string; key: string; opts: { global?: { headers?: Record<string, string> } } }[] = [];
const tokenUsers = new Map<string, { id: string }>();

vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string, opts: { global?: { headers?: Record<string, string> } }) => {
    created.push({ url, key, opts });
    return {
      kind: "token-client",
      auth: {
        getUser: async (token: string) => {
          const user = tokenUsers.get(token);
          return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: "invalid JWT" } };
        },
      },
    };
  },
}));

const cookieUser: { current: { id: string } | null } = { current: null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    kind: "cookie-client",
    auth: { getUser: async () => ({ data: { user: cookieUser.current } }) },
  }),
}));

import { getRequestSupabase } from "./request-client";

function req(headers: Record<string, string> = {}) {
  return new Request("https://www.frenzsave.com/api/posts/x/react", { headers });
}

beforeEach(() => {
  created.length = 0;
  tokenUsers.clear();
  cookieUser.current = null;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
});

describe("getRequestSupabase", () => {
  it("uses a client that carries the app's Bearer token, so RLS applies to that member", async () => {
    tokenUsers.set("jwt-app", { id: "user-app" });
    const r = await getRequestSupabase(req({ Authorization: "Bearer jwt-app" }));
    expect(r.via).toBe("bearer");
    expect(r.user?.id).toBe("user-app");
    expect((r.supabase as unknown as { kind: string }).kind).toBe("token-client");
    expect(created[0]?.opts.global?.headers?.Authorization).toBe("Bearer jwt-app");
    expect(created[0]?.key).toBe("anon"); // the public key — never the service role
  });

  it("falls back to the cookie session when the Bearer token is rejected", async () => {
    cookieUser.current = { id: "user-web" };
    const r = await getRequestSupabase(req({ Authorization: "Bearer forged" }));
    expect(r.via).toBe("cookie");
    expect(r.user?.id).toBe("user-web");
    expect((r.supabase as unknown as { kind: string }).kind).toBe("cookie-client");
  });

  it("leaves web requests (no Authorization header) on the cookie client", async () => {
    cookieUser.current = { id: "user-web" };
    const r = await getRequestSupabase(req());
    expect(r.via).toBe("cookie");
    expect(r.user?.id).toBe("user-web");
    expect(created).toHaveLength(0);
  });

  it("returns no user when neither credential is valid", async () => {
    const r = await getRequestSupabase(req({ Authorization: "Bearer forged" }));
    expect(r.user).toBeNull();
  });
});
