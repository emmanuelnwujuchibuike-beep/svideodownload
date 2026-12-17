import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The chat routes the native app uses (GET /api/messages, GET /api/messages/[id],
  POST /api/messages) resolve the member through getSessionUser, so a Bearer token
  from the app works and the web cookie still does. These tests pin WHO the routes
  act for; the chat logic itself is covered in lib/social/messages.test.ts.
*/

const sessionUser: { current: { id: string; email: string | null; via: "bearer" | "cookie" } | null } = { current: null };
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: vi.fn(async () => sessionUser.current) }));

const listConversations = vi.fn(async (_userId: string, _opts?: unknown) => [{ id: "c1", unread: true }]);
const getConversation = vi.fn(async (_id: string, _userId: string) => ({ messages: [], syncedAt: "2026-12-17T00:00:00Z" }));
const sendMessage = vi.fn(async (_userId: string, _conversationId: string, _body: string, _opts?: unknown) => ({ ok: true as const, id: "m1" }));
vi.mock("@/lib/social/messages", () => ({
  listConversations: (...a: [string, unknown?]) => listConversations(...a),
  getConversation: (...a: [string, string]) => getConversation(...a),
  sendMessage: (...a: [string, string, string, unknown?]) => sendMessage(...a),
  viewerTypingIndicatorsEnabled: async () => true,
}));
vi.mock("@/lib/social/friends", () => ({ listIncomingFriendRequests: async () => [] }));
vi.mock("@/lib/rate-limit", () => ({ messageLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/notifications/smart-delivery", () => ({ sendSmartPush: async () => undefined }));
vi.mock("@/lib/sub/posts", () => ({ readSubPostGate: async () => null }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
// Fails the test if a changed route still reaches for the cookie-only client.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("cookie-only client used");
  },
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => undefined }));

import { GET as threadGET } from "./[id]/route";
import { GET as inboxGET, POST as sendPOST } from "./route";

const CONV = "0f0e1d2c-3b4a-4596-8877-665544332211";
const bearer = { Authorization: "Bearer jwt-app" };

beforeEach(() => {
  sessionUser.current = null;
  listConversations.mockClear();
  getConversation.mockClear();
  sendMessage.mockClear();
});

describe("chat routes accept the native app's Bearer sign-in", () => {
  it("GET /api/messages lists the Bearer member's own inbox", async () => {
    sessionUser.current = { id: "user-app", email: null, via: "bearer" };
    const res = await inboxGET(new Request("https://x/api/messages", { headers: bearer }));
    expect(res.status).toBe(200);
    expect(listConversations).toHaveBeenCalledWith("user-app");
    expect((await res.json()).unread).toBe(1);
  });

  it("GET /api/messages answers an empty inbox when nobody is signed in", async () => {
    const res = await inboxGET(new Request("https://x/api/messages"));
    expect(await res.json()).toEqual({ conversations: [] });
    expect(listConversations).not.toHaveBeenCalled();
  });

  it("GET /api/messages/[id] opens the thread as the Bearer member, and 401s without one", async () => {
    sessionUser.current = { id: "user-app", email: null, via: "bearer" };
    const ok = await threadGET(new Request(`https://x/api/messages/${CONV}`, { headers: bearer }), { params: Promise.resolve({ id: CONV }) });
    expect(ok.status).toBe(200);
    expect(getConversation.mock.calls[0]?.[1]).toBe("user-app");

    sessionUser.current = null;
    const no = await threadGET(new Request(`https://x/api/messages/${CONV}`), { params: Promise.resolve({ id: CONV }) });
    expect(no.status).toBe(401);
  });

  it("POST /api/messages sends as the Bearer member", async () => {
    sessionUser.current = { id: "user-app", email: null, via: "bearer" };
    const res = await sendPOST(
      new Request("https://x/api/messages", {
        method: "POST",
        headers: { ...bearer, "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: CONV, body: "Hello from the app", clientId: "c-1" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(sendMessage.mock.calls[0]?.slice(0, 3)).toEqual(["user-app", CONV, "Hello from the app"]);
  });

  it("POST /api/messages refuses a request with no sign-in", async () => {
    const res = await sendPOST(
      new Request("https://x/api/messages", { method: "POST", body: JSON.stringify({ conversationId: CONV, body: "hi" }) }),
    );
    expect(res.status).toBe(401);
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
