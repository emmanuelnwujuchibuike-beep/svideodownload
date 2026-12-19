import { describe, expect, it, vi } from "vitest";

import { COUNTRY_CODES } from "@/lib/geo/countries";
import { SUGGESTION_FILTERS as SERVER_SUGGESTION_FILTERS } from "@/lib/social/graph/suggestions";
import { PROFILE_ACCENTS as SERVER_ACCENT_LIST, PROFILE_ACCENT_KEYS as SERVER_ACCENTS, PROFILE_MOODS as SERVER_MOODS } from "@/lib/social/profile-moods";

import { COUNTRIES, countryNameOf, FrenzsaveClient, PROFILE_ACCENT_KEYS, PROFILE_ACCENT_LABELS, PROFILE_MOODS, SUGGESTION_FILTERS } from "./index";

/* The app's Profile and Settings calls: each pinned to the website's route, method and body, and the lists the app
   offers pinned to the server's own, so a choice the server would reject can never be offered. */

function harness(json: unknown = { ok: true }) {
  const calls: { url: URL; method: string; body: unknown; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? "(none)", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { api: new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" }), calls };
}

describe("lists the app offers match the server's", () => {
  it("moods and accents", () => {
    expect([...PROFILE_MOODS]).toEqual([...SERVER_MOODS]);
    expect([...PROFILE_ACCENT_KEYS]).toEqual([...SERVER_ACCENTS]);
    expect(Object.fromEntries(SERVER_ACCENT_LIST.map((a) => [a.key, a.label]))).toEqual(PROFILE_ACCENT_LABELS);
  });
  it("countries, with a name for each", () => {
    expect(COUNTRIES.map(([c]) => c)).toEqual([...COUNTRY_CODES]);
    expect(countryNameOf("NG")).toBe("Nigeria");
    expect(countryNameOf("ZZ")).toBe("ZZ");
    expect(COUNTRIES.every(([c, n]) => n && n !== c)).toBe(true);
  });
});

describe("account calls hit the website's routes with the Bearer token", () => {
  it.each([
    ["updateProfile", (a: FrenzsaveClient) => a.updateProfile({ banner_url: "https://x/b.jpg", visibility: "private" }), "PATCH", "/api/profile", { banner_url: "https://x/b.jpg", visibility: "private" }],
    ["saveLocation", (a: FrenzsaveClient) => a.saveLocation({ countryCode: "NG", city: "Lagos", visibility: "friends" }), "PUT", "/api/profile/location", { countryCode: "NG", city: "Lagos", visibility: "friends" }],
    ["savePrivacy", (a: FrenzsaveClient) => a.savePrivacy({ read_receipts_enabled: false }), "PATCH", "/api/privacy", { read_receipts_enabled: false }],
    ["saveNotificationSettings", (a: FrenzsaveClient) => a.saveNotificationSettings({ pushEnabled: false }), "PATCH", "/api/notification-settings", { pushEnabled: false }],
    ["setPresence", (a: FrenzsaveClient) => a.setPresence("dnd"), "PATCH", "/api/presence-status", { status: "dnd" }],
    ["requestDeletion", (a: FrenzsaveClient) => a.requestDeletion(), "POST", "/api/account/delete", undefined],
    ["cancelDeletion", (a: FrenzsaveClient) => a.cancelDeletion(), "DELETE", "/api/account/delete", undefined],
    ["block", (a: FrenzsaveClient) => a.block("u-2"), "POST", "/api/block/u-2", undefined],
    // reads must say GET: the plain-route helper sends POST when no method is given
    ["location", (a: FrenzsaveClient) => a.location(), "GET", "/api/profile/location", undefined],
    ["privacySettings", (a: FrenzsaveClient) => a.privacySettings(), "GET", "/api/privacy", undefined],
    ["notificationSettings", (a: FrenzsaveClient) => a.notificationSettings(), "GET", "/api/notification-settings", undefined],
    ["myPresence", (a: FrenzsaveClient) => a.myPresence("me"), "GET", "/api/presence-status", undefined],
    ["deletionState", (a: FrenzsaveClient) => a.deletionState(), "GET", "/api/account/delete", undefined],
    ["exportData", (a: FrenzsaveClient) => a.exportData(), "GET", "/api/account/export", undefined],
  ] as const)("%s", async (_n, call, method, path, body) => {
    const { api, calls } = harness();
    await call(api);
    expect(calls[0]!.url.pathname).toBe(path);
    expect(calls[0]!.method).toBe(method);
    expect(calls[0]!.body).toEqual(body);
    expect(calls[0]!.auth).toBe("Bearer jwt");
  });

  it("reads every privacy setting with ?all=1", async () => {
    const { api, calls } = harness({ settings: { read_receipts_enabled: true } });
    expect(await api.privacySettings()).toEqual({ read_receipts_enabled: true });
    expect(calls[0]!.url.searchParams.get("all")).toBe("1");
  });

  it("reads your own online status", async () => {
    const { api, calls } = harness({ statuses: { me: "busy" } });
    expect(await api.myPresence("me")).toBe("busy");
    expect(calls[0]!.url.searchParams.get("ids")).toBe("me");
  });
});

describe("a refused plain route keeps its body", () => {
  it("deletion's 409 reasons reach the app as details", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: "Settle your money before deleting your account.", reasons: ["You have a balance."] }), { status: 409, headers: { "content-type": "application/json" } }));
    const api = new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" });
    const err = await api.requestDeletion().catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, message: "Settle your money before deleting your account.", details: { reasons: ["You have a balance."] } });
  });
});

describe("plain-route reads are GET", () => {
  it.each([
    ["search", (a: FrenzsaveClient) => a.search("ada")],
    ["friends", (a: FrenzsaveClient) => a.friends()],
    ["groupMembers", (a: FrenzsaveClient) => a.groupMembers("c-1")],
    ["messageReactors", (a: FrenzsaveClient) => a.messageReactors("m-1")],
    ["starredMessages", (a: FrenzsaveClient) => a.starredMessages()],
    ["poll", (a: FrenzsaveClient) => a.poll("p-1")],
  ] as const)("%s", async (_n, call) => {
    const { api, calls } = harness({ items: [], members: [], reactors: [] });
    await (call(api) as Promise<unknown>).catch(() => undefined);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.body).toBeUndefined();
  });
});

describe("people suggestions (Explore's 'around you' rail, Add friends)", () => {
  it("offers the server's filters, no more, no fewer", () => {
    expect([...SUGGESTION_FILTERS]).toEqual([...SERVER_SUGGESTION_FILTERS]);
  });
  it("sends GET with the filter only when it narrows", async () => {
    const h = harness({ people: [{ id: "u1" }] });
    expect(await h.api.peopleSuggestions(12, undefined, "nearby")).toEqual([{ id: "u1" }]);
    await h.api.peopleSuggestions(20);
    expect(h.calls.map((c) => [c.method, c.url.pathname, c.url.search])).toEqual([
      ["GET", "/api/people/suggestions", "?limit=12&filter=nearby"],
      ["GET", "/api/people/suggestions", "?limit=20"],
    ]);
  });
});

describe("message settings", () => {
  it("reads the message switches and saves each on its own, with keys the route's schema reads", async () => {
    const h = harness({ settings: {}, messageEmail: { on: false, hasPush: true, ready: true }, messageRequest: { push: true, email: false, ready: true }, giftNotify: { push: false, email: true, ready: true } });
    const p = await h.api.messageNotifyPrefs();
    expect(p.messageEmail.on).toBe(false);
    expect(p.giftNotify.push).toBe(false);
    await h.api.saveMessageNotifyPref({ giftPush: true });
    expect(h.calls.map((c) => [c.method, c.url.pathname, c.body])).toEqual([
      ["GET", "/api/notification-settings", undefined],
      ["PATCH", "/api/notification-settings", { giftPush: true }],
    ]);
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("app/api/notification-settings/route.ts", "utf8");
    for (const k of ["messageEmail", "messageRequestPush", "messageRequestEmail", "giftPush", "giftEmail"]) expect(route).toContain(`${k}: z.boolean()`);
  });
});

describe("another member's profile", () => {
  it("reads the app route by handle, without the @", async () => {
    const h = harness({ ok: true, data: { id: "u", handle: "ada", posts: [] } });
    const p = await h.api.personProfile("@ada");
    expect(p.handle).toBe("ada");
    expect(h.calls.map((c) => [c.method, c.url.pathname])).toEqual([["GET", "/api/v1/app/people/ada"]]);
    expect(h.calls[0]!.auth).toBe("Bearer jwt");
  });
});

describe("your profile hub in the app", () => {
  it("reads one section by key from the Bearer route, and writes capsules and journal entries to theirs", async () => {
    const h = harness({ ok: true, data: { key: "reputation" } });
    await h.api.profileHub("reputation");
    await h.api.sealTimeCapsule({ title: "t", message: "m", unlockAt: "2030-01-01T00:00:00.000Z" });
    await h.api.writeJournal({ content: "hi", mood: null });
    expect(h.calls.map((c) => [c.method, c.url.pathname])).toEqual([
      ["GET", "/api/v1/app/profile/hub/reputation"],
      ["POST", "/api/v1/app/time-capsules"],
      ["POST", "/api/v1/app/journal"],
    ]);
    expect(h.calls.every((c) => c.auth === "Bearer jwt")).toBe(true);
    expect(h.calls[1]!.body).toEqual({ title: "t", message: "m", unlockAt: "2030-01-01T00:00:00.000Z" });
  });
  it("the routes read the Bearer session (getSessionUser), never only the cookie", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["app/api/v1/app/profile/hub/[key]/route.ts", "app/api/v1/app/time-capsules/route.ts", "app/api/v1/app/journal/route.ts"]) {
      expect(readFileSync(f, "utf8"), f).toContain("getSessionUser(request)");
    }
  });
});
