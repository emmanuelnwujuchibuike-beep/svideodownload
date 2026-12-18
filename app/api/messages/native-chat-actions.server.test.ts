import fs from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Every chat action the website has (react, edit, unsend, pin, star, forward, typing, polls, search,
  mute / pin / archive a chat, groups and their members) must also work from the native app, which
  signs in with a Bearer token and has no cookie. Two guards:

  1. A source scan: no route under /api/messages or /api/conversations may resolve the member
     through the cookie-only client. It is checked against a bad fixture first, so it can fail.
  2. Behaviour: the routes act for the member the Bearer token names, and answer 401 without one.
*/

const ROOTS = ["app/api/messages", "app/api/conversations"];

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? routeFiles(p) : e.name === "route.ts" ? [p] : [];
  });
}

/** True when a route resolves the signed-in member only from the cookie (the native app can't reach it). */
export function cookieOnlyAuth(source: string): boolean {
  return /createClient\(\)[\s\S]{0,120}auth\.getUser\(\)/.test(source) || /await createClient\(\);\s*\n\s*const \{\s*\n?\s*data: \{ user \}/.test(source);
}

describe("chat routes never resolve the member from the cookie alone", () => {
  it("the scan catches a cookie-only route (teeth)", () => {
    const bad = `const supabase = await createClient();\n  const {\n    data: { user },\n  } = await supabase.auth.getUser();`;
    expect(cookieOnlyAuth(bad)).toBe(true);
    expect(cookieOnlyAuth(`const { supabase, user } = await getRequestSupabase(request);`)).toBe(false);
  });

  it("every /api/messages and /api/conversations route accepts the app's Bearer sign-in", () => {
    const files = ROOTS.flatMap((r) => routeFiles(path.join(process.cwd(), r)));
    expect(files.length).toBeGreaterThanOrEqual(24);
    const offenders = files.filter((f) => cookieOnlyAuth(fs.readFileSync(f, "utf8"))).map((f) => path.relative(process.cwd(), f));
    expect(offenders).toEqual([]);
  });
});

const member = { id: "22222222-2222-4222-8222-222222222222" as string | null };
const seen = vi.fn();
vi.mock("@/lib/supabase/request-client", () => ({
  getRequestSupabase: async (req: Request) => {
    seen(req.headers.get("authorization"));
    return { supabase: {}, user: member.id ? { id: member.id } : null, via: "bearer" };
  },
}));
// Fails the test if a route still reaches for the cookie-only client.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("cookie-only client used");
  },
}));
const setConversationPrefs = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
const editMessage = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
const deleteMessage = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
const setMessagePinned = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
vi.mock("@/lib/social/messages", () => ({
  setConversationPrefs: (...a: unknown[]) => setConversationPrefs(...a),
  editMessage: (...a: unknown[]) => editMessage(...a),
  deleteMessage: (...a: unknown[]) => deleteMessage(...a),
  setMessagePinned: (...a: unknown[]) => setMessagePinned(...a),
  getOrCreateConversation: (s: string, r: string) => getOrCreateConversation(s, r),
}));
const BLOCKED_ID = "44444444-4444-4444-8444-444444444444";
const getOrCreateConversation = vi.fn(async (_s: string, r: string) => (r === BLOCKED_ID ? { ok: false as const, reason: "blocked" } : { ok: true as const, id: "conv-1" }));

const prefs = await import("../conversations/[id]/me/route");
const msg = await import("./msg/[id]/route");
const pin = await import("./msg/[id]/pin/route");

const ID = "0f0e1d2c-3b4a-4596-8877-665544332211";
const params = { params: Promise.resolve({ id: ID }) };
const req = (method: string, body?: unknown) =>
  new Request(`https://x/api/${ID}`, { method, headers: { Authorization: "Bearer jwt-app", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

describe("chat actions act for the Bearer member", () => {
  beforeEach(() => {
    member.id = "22222222-2222-4222-8222-222222222222";
    seen.mockClear();
    for (const f of [setConversationPrefs, editMessage, deleteMessage, setMessagePinned]) f.mockClear();
  });

  it("mutes, pins and archives a chat for the member", async () => {
    expect((await prefs.PATCH(req("PATCH", { muted: true, pinned: true }), params)).status).toBe(200);
    expect(seen).toHaveBeenCalledWith("Bearer jwt-app");
    expect(setConversationPrefs).toHaveBeenCalledWith(member.id, ID, { muted: true, pinned: true });
  });

  it("edits, unsends and pins a message as the member", async () => {
    expect((await msg.PATCH(req("PATCH", { body: "fixed typo" }), params)).status).toBe(200);
    expect(editMessage).toHaveBeenCalledWith(member.id, ID, "fixed typo");
    expect((await msg.DELETE(req("DELETE"), params)).status).toBe(200);
    expect(deleteMessage).toHaveBeenCalledWith(member.id, ID);
    expect((await pin.POST(req("POST"), params)).status).toBe(200);
    expect(setMessagePinned).toHaveBeenCalledWith(member.id, ID, true);
  });

  it("answers 401 and changes nothing without a sign-in", async () => {
    member.id = null;
    expect((await prefs.PATCH(req("PATCH", { muted: true }), params)).status).toBe(401);
    expect((await msg.DELETE(req("DELETE"), params)).status).toBe(401);
    expect(setConversationPrefs).not.toHaveBeenCalled();
    expect(deleteMessage).not.toHaveBeenCalled();
  });
});

const BLOCKED = BLOCKED_ID;
const direct = await import("../conversations/direct/route");

describe("POST /api/conversations/direct — the app starts a chat", () => {
  it("opens the chat for the Bearer member, with the website's rules", async () => {
    member.id = "22222222-2222-4222-8222-222222222222";
    const ok = await direct.POST(req("POST", { recipientId: ID }));
    expect(await ok.json()).toEqual({ ok: true, id: "conv-1" });
    expect(getOrCreateConversation).toHaveBeenCalledWith(member.id, ID);
    expect((await direct.POST(req("POST", { recipientId: BLOCKED }))).status).toBe(403);
    expect((await direct.POST(req("POST", { recipientId: member.id }))).status).toBe(400);
    member.id = null;
    expect((await direct.POST(req("POST", { recipientId: ID }))).status).toBe(401);
  });
});
