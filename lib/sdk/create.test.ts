import { describe, expect, it, vi } from "vitest";

import { AUDIENCES } from "@/lib/compose/rules";

import { FrenzsaveClient, POST_AUDIENCES } from "./index";

/* The app's Create calls, each pinned to the website's own route, method and body. */

function harness(json: unknown = { ok: true }, status = 200) {
  const calls: { url: URL; method: string; body: unknown; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? "(none)", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
  });
  return { api: new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" }), calls };
}

describe("create", () => {
  it("offers the server's audiences", () => {
    expect([...POST_AUDIENCES]).toEqual([...AUDIENCES]);
  });

  it.each([
    ["openDraft", (a: FrenzsaveClient) => a.openDraft("cd_1"), "POST", "/api/compose/draft", { clientDraftId: "cd_1" }],
    ["saveDraftFields", (a: FrenzsaveClient) => a.saveDraftFields("d", { caption: "hi" }), "PATCH", "/api/compose/draft", { draftId: "d", fields: { caption: "hi" } }],
    ["discardDraft", (a: FrenzsaveClient) => a.discardDraft("d"), "DELETE", "/api/compose/draft", undefined],
    ["registerMedia", (a: FrenzsaveClient) => a.registerMedia("d", { kind: "image", mime: "image/jpeg", sizeBytes: 10 }), "POST", "/api/compose/media", { draftId: "d", kind: "image", mime: "image/jpeg", sizeBytes: 10 }],
    ["mediaPartLinks", (a: FrenzsaveClient) => a.mediaPartLinks("m"), "POST", "/api/compose/media/parts", { mediaId: "m" }],
    ["mediaPutLink", (a: FrenzsaveClient) => a.mediaPutLink("m"), "POST", "/api/compose/media/parts", { mediaId: "m", single: true }],
    ["completeMedia", (a: FrenzsaveClient) => a.completeMedia("m", "https://x/t.jpg"), "POST", "/api/compose/media/complete", { mediaId: "m", thumbnailUrl: "https://x/t.jpg" }],
    ["removeMedia", (a: FrenzsaveClient) => a.removeMedia("m"), "DELETE", "/api/compose/media", undefined],
    ["reorderMedia", (a: FrenzsaveClient) => a.reorderMedia("d", ["b", "a"]), "POST", "/api/compose/reorder", { draftId: "d", order: ["b", "a"] }],
    ["publishDraft", (a: FrenzsaveClient) => a.publishDraft("d"), "POST", "/api/compose/publish", { draftId: "d" }],
    ["publishStory", (a: FrenzsaveClient) => a.publishStory({ mediaUrl: "https://x/v.mp4", mediaKind: "video", destination: "reel" }), "POST", "/api/stories", { mediaUrl: "https://x/v.mp4", mediaKind: "video", destination: "reel" }],
  ] as const)("%s", async (_n, call, method, path, body) => {
    const { api, calls } = harness({ ok: true, draft: {}, media: {}, captions: [], uploadUrl: "u" });
    await call(api);
    expect(calls[0]!.url.pathname).toBe(path);
    expect(calls[0]!.method).toBe(method);
    expect(calls[0]!.body).toEqual(body);
    expect(calls[0]!.auth).toBe("Bearer jwt");
  });

  it("puts the id in the query for deletes", async () => {
    const { api, calls } = harness();
    await api.removeMedia("m-9");
    expect(calls[0]!.url.searchParams.get("id")).toBe("m-9");
  });

  it("reads the presign envelope", async () => {
    const { api, calls } = harness({ ok: true, data: { backend: "r2", key: "k", uploadUrl: "https://r2/put", publicUrl: "https://cdn/k" } });
    expect(await api.presignUpload("video", "mp4")).toEqual({ backend: "r2", key: "k", uploadUrl: "https://r2/put", publicUrl: "https://cdn/k" });
    expect(calls[0]!.url.pathname).toBe("/api/uploads/presign");
  });

  it("shows a compose refusal's words, not its code", async () => {
    const { api } = harness({ error: "rate_limited", message: "You're doing that a lot. Try again in a little while." }, 429);
    await expect(api.publishDraft("d")).rejects.toThrow("You're doing that a lot. Try again in a little while.");
  });
});
