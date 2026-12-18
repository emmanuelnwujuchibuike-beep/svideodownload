import { describe, expect, it, vi } from "vitest";

import { COMMENT_REACTIONS } from "@/lib/social/comment-meta";

import { FrenzsaveClient, MESSAGE_REACTIONS } from "./index";

/*
  The chat calls the native app makes. Each must reach the route the website uses, with the Bearer
  token, the right method and the body that route's zod schema reads — a wrong path or field would
  fail silently in the app ("Couldn't react"), so every call is pinned here.
*/

function harness() {
  const calls: { url: string; method: string; body: unknown; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: headers.get("authorization") });
    return new Response(JSON.stringify({ ok: true, id: "c1", members: [], results: [], items: [], reactors: [] }), { status: 200, headers: { "content-type": "application/json" } });
  });
  const api = new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" });
  return { api, calls };
}

const M = "m-1";
const C = "c-1";

describe("SDK chat calls hit the website's routes", () => {
  it("offers exactly the reactions the server accepts", () => {
    expect([...MESSAGE_REACTIONS]).toEqual([...COMMENT_REACTIONS]);
  });

  it.each([
    ["reactToMessage", (a: FrenzsaveClient) => a.reactToMessage(M, "🔥"), "POST", `/api/messages/msg/${M}/reactions`, { emoji: "🔥" }],
    ["unreactToMessage", (a: FrenzsaveClient) => a.unreactToMessage(M), "DELETE", `/api/messages/msg/${M}/reactions`, undefined],
    ["editMessage", (a: FrenzsaveClient) => a.editMessage(M, "fixed"), "PATCH", `/api/messages/msg/${M}`, { body: "fixed" }],
    ["unsendMessage", (a: FrenzsaveClient) => a.unsendMessage(M), "DELETE", `/api/messages/msg/${M}`, undefined],
    ["pinMessage on", (a: FrenzsaveClient) => a.pinMessage(M, true), "POST", `/api/messages/msg/${M}/pin`, undefined],
    ["pinMessage off", (a: FrenzsaveClient) => a.pinMessage(M, false), "DELETE", `/api/messages/msg/${M}/pin`, undefined],
    ["starMessage on", (a: FrenzsaveClient) => a.starMessage(M, true), "POST", `/api/messages/msg/${M}/star`, undefined],
    ["forwardMessage", (a: FrenzsaveClient) => a.forwardMessage(M, [C]), "POST", `/api/messages/msg/${M}/forward`, { to: [C] }],
    ["sendMessage reply", (a: FrenzsaveClient) => a.sendMessage({ conversationId: C, body: "hi", clientId: "k", replyToId: M }), "POST", `/api/messages`, { conversationId: C, body: "hi", clientId: "k", replyToId: M }],
    ["startDirectChat", (a: FrenzsaveClient) => a.startDirectChat("u-2"), "POST", `/api/conversations/direct`, { recipientId: "u-2" }],
    ["createGroup", (a: FrenzsaveClient) => a.createGroup("Crew", ["u-2"]), "POST", `/api/conversations`, { title: "Crew", memberIds: ["u-2"] }],
    ["setChatPrefs", (a: FrenzsaveClient) => a.setChatPrefs(C, { muted: true }), "PATCH", `/api/conversations/${C}/me`, { muted: true }],
    ["addGroupMembers", (a: FrenzsaveClient) => a.addGroupMembers(C, ["u-3"]), "POST", `/api/conversations/${C}/members`, { userIds: ["u-3"] }],
    ["removeGroupMember", (a: FrenzsaveClient) => a.removeGroupMember(C, "u-3"), "DELETE", `/api/conversations/${C}/members/u-3`, undefined],
    ["setGroupRole", (a: FrenzsaveClient) => a.setGroupRole(C, "u-3", "owner"), "PATCH", `/api/conversations/${C}/members/u-3`, { role: "owner" }],
    ["votePoll", (a: FrenzsaveClient) => a.votePoll("p-1", 2), "POST", `/api/messages/polls/p-1/vote`, { optionIndex: 2 }],
    ["createPoll", (a: FrenzsaveClient) => a.createPoll(C, "Where?", ["A", "B"]), "POST", `/api/messages/polls`, { conversationId: C, question: "Where?", options: ["A", "B"] }],
    ["typingPush", (a: FrenzsaveClient) => a.typingPush(C), "POST", `/api/messages/${C}/typing`, undefined],
  ] as const)("%s", async (_name, call, method, path, body) => {
    const { api, calls } = harness();
    await call(api);
    expect(calls).toHaveLength(1);
    const c = calls[0]!;
    expect(new URL(c.url).pathname).toBe(path);
    expect(c.method).toBe(method);
    expect(c.body).toEqual(body);
    expect(c.auth).toBe("Bearer jwt");
  });

  it("searches with the query string the route reads", async () => {
    const { api, calls } = harness();
    await api.searchMessages("pizza", C);
    const u = new URL(calls[0]!.url);
    expect(u.pathname).toBe("/api/messages/search");
    expect(u.searchParams.get("q")).toBe("pizza");
    expect(u.searchParams.get("conversationId")).toBe(C);
  });

  it("teeth: a call to the wrong route is caught", async () => {
    const { api, calls } = harness();
    await api.unsendMessage(M);
    expect(new URL(calls[0]!.url).pathname).not.toBe(`/api/messages/${M}`);
  });
});

describe("chat options sheet", () => {
  it("offers exactly the website's pickable themes, each one the server accepts", async () => {
    const { CHAT_THEMES } = await import("./index");
    const { CONVERSATION_THEMES } = await import("@/lib/social/message-meta");
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("features/social/thread-options-sheet.tsx", "utf8");
    const line = /PICKABLE_THEMES[^=]*=\s*\[([^\]]*)\]/.exec(src)?.[1] ?? "";
    const website = [...line.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
    expect(website.length).toBeGreaterThan(0);
    expect([...CHAT_THEMES]).toEqual(website);
    for (const t of CHAT_THEMES) expect(CONVERSATION_THEMES).toContain(t);
  });
  it("reads and saves settings, and reports, on the website's routes", async () => {
    const { api, calls } = harness();
    await api.chatSettings(C);
    await api.saveChatSettings(C, { theme: "pink" });
    await api.saveChatSettings(C, { disappearAfterSeconds: null });
    await api.report("user", "u-9", "Spam");
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["GET", `https://frenz.test/api/conversations/${C}`, undefined],
      ["PATCH", `https://frenz.test/api/conversations/${C}`, { theme: "pink" }],
      ["PATCH", `https://frenz.test/api/conversations/${C}`, { disappearAfterSeconds: null }],
      ["POST", "https://frenz.test/api/report", { targetType: "user", targetId: "u-9", reason: "Spam" }],
    ]);
    expect(calls.every((c) => c.auth === "Bearer jwt")).toBe(true);
  });
});
