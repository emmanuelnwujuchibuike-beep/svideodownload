import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  POST/DELETE /api/posts/[id]/react take their client from getRequestSupabase, so the
  native app's Bearer sign-in works and every write still runs under the member's own
  RLS (the client getRequestSupabase returns), never the service role.
*/

const inserts: Record<string, unknown>[] = [];
const deletes: Record<string, string>[] = [];
function fakeClient() {
  return {
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        inserts.push(row);
        return { error: null };
      },
      delete: () => {
        const filters: Record<string, string> = {};
        const chain = {
          eq: (k: string, v: string) => {
            filters[k] = v;
            if (Object.keys(filters).length === 3) {
              deletes.push(filters);
              return Promise.resolve({ error: null });
            }
            return chain;
          },
        };
        return chain;
      },
    }),
  };
}

const current: { user: { id: string } | null } = { user: null };
vi.mock("@/lib/supabase/request-client", () => ({
  getRequestSupabase: async () => ({ supabase: fakeClient(), user: current.user, via: "bearer" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("cookie-only client used");
  },
}));
vi.mock("@/lib/rate-limit", () => ({ trackLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/push/social-push", () => ({ pushSocialEvent: async () => undefined }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { DELETE, POST } from "./route";

const POST_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const params = { params: Promise.resolve({ id: POST_ID }) };
const call = (method: "POST" | "DELETE", body: unknown) =>
  new Request(`https://x/api/posts/${POST_ID}/react`, {
    method,
    headers: { Authorization: "Bearer jwt-app", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  inserts.length = 0;
  deletes.length = 0;
  current.user = null;
});

describe("post reactions from the native app", () => {
  it("likes as the Bearer member", async () => {
    current.user = { id: "user-app" };
    const res = await POST(call("POST", { type: "like" }), params);
    expect(res?.status).toBe(200);
    expect(inserts[0]).toMatchObject({ user_id: "user-app", post_id: POST_ID, type: "like" });
  });

  it("unsaves as the Bearer member", async () => {
    current.user = { id: "user-app" };
    const res = await DELETE(call("DELETE", { type: "save" }), params);
    expect(res?.status).toBe(200);
    expect(deletes[0]).toEqual({ user_id: "user-app", post_id: POST_ID, type: "save" });
  });

  it("refuses without a sign-in and writes nothing", async () => {
    const res = await POST(call("POST", { type: "like" }), params);
    expect(res?.status).toBe(401);
    expect(inserts).toHaveLength(0);
  });
});
