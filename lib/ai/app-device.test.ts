import { describe, expect, it, vi } from "vitest";

import { DEVICE_COOKIE, readDeviceId } from "@/lib/ai/character-replace/free-access";
import { FrenzsaveClient } from "@/lib/sdk/client";

/*
  "Ai doesn't work on the app" (owner, 2026-12-19). The iPhone app may only make the complimentary video, and the
  complimentary video needs a device marker. The app kept no cookie for its first request and the SDK's action routes
  sent no install id, so every quote read "pending" and Generate never turned on. Both halves are pinned here.
*/
const req = (headers: Record<string, string>) => new Request("https://www.frenzsave.com/api/ai/video/quote", { method: "POST", headers });
const ID = "0123456789abcdef0123456789abcdef";

describe("the server finds the app's device", () => {
  it("reads the app's install id (X-Frenz-Device) when the request says it is the app", () => {
    expect(readDeviceId(req({ "x-client": "ios", "x-frenz-device": ID }))).toBe(`app_${ID}`);
    expect(readDeviceId(req({ "x-client": "android", "x-frenz-device": ID }))).toBe(`app_${ID}`);
  });
  it("the website keeps the cookie alone: a browser's header is not read", () => {
    expect(readDeviceId(req({ "x-frenz-device": ID }))).toBeNull();
    expect(readDeviceId(req({ "x-client": "web", "x-frenz-device": ID }))).toBeNull();
  });
  it("the cookie still wins, and a malformed id is refused", () => {
    expect(readDeviceId(req({ cookie: `${DEVICE_COOKIE}=cookieid_123456789012`, "x-client": "ios", "x-frenz-device": ID }))).toBe("cookieid_123456789012");
    expect(readDeviceId(req({ "x-client": "ios", "x-frenz-device": "short" }))).toBeNull();
    expect(readDeviceId(req({ "x-client": "ios", "x-frenz-device": "bad id; with spaces and more" }))).toBeNull();
    expect(readDeviceId(req({ "x-client": "ios" }))).toBeNull();
  });
});

describe("the app sends its device on the AI routes", () => {
  it("aiVideoQuote carries X-Frenz-Device and X-Client", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: false, reason: "x" }), { status: 200 }));
    const api = new FrenzsaveClient({ baseUrl: "https://www.frenzsave.com", client: "ios", getDeviceId: async () => ID, fetch: fetch as unknown as typeof globalThis.fetch });
    await api.aiVideoQuote({ prompt: "a dog", options: { durationSeconds: 3, aspectRatio: "9:16", resolution: "720p", audio: "off" } });
    const headers = fetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers["X-Frenz-Device"]).toBe(ID);
    expect(headers["X-Client"]).toBe("ios");
  });
});
