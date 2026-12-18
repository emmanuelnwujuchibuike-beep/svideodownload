import { describe, expect, it, vi } from "vitest";

import { GIFT_BATCH_MAX as SERVER_BATCH_MAX, GIFT_NOTE_MAX as SERVER_NOTE_MAX, normalizeGiftNote } from "@/lib/gift/batch";
import { previewConversion as serverPreview, type FgcConversionRules } from "@/lib/gift/conversion-rules";
import { fgcText } from "@/features/gift/gift-format";
import { fc, signedFc } from "@/features/wallet/money";

import { coinText, fcText, signedFcText, FrenzsaveClient, GIFT_BATCH_MAX, GIFT_NOTE_MAX, giftKey, giftNote, previewConversion } from "./index";

/* The app's wallet and gift calls: the website's routes, methods and bodies, and the pure helpers pinned to the
   website's own rules so the app can never preview or allow something the server would price or refuse differently. */

function harness(json: unknown = { ok: true }) {
  const calls: { url: URL; method: string; body: unknown; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? "(none)", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { api: new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" }), calls };
}

describe("gift rules match the server's", () => {
  it("batch and note limits", () => {
    expect(GIFT_BATCH_MAX).toBe(SERVER_BATCH_MAX);
    expect(GIFT_NOTE_MAX).toBe(SERVER_NOTE_MAX);
  });
  it("notes are cleaned and refused exactly as the server does", () => {
    for (const raw of ["", "   ", " hi ", "a\nb", "x".repeat(200), "x".repeat(201), "😀".repeat(200), "😀".repeat(201), "tab\there"]) {
      expect(giftNote(raw)).toEqual(normalizeGiftNote(raw));
    }
  });
  it("amounts read the same as on the website", () => {
    for (const v of [0, 5, 100, 5000, 1234567, -250]) expect(coinText(v)).toBe(fgcText(v));
  });
  it("Frenz Coin amounts read the same as on the website", () => {
    for (const [c, per] of [[0, 100], [5, 100], [123456, 100], [-5600, 100], [5000, 50]] as const) {
      expect(fcText(c, per)).toBe(fc(c, per));
      expect(signedFcText(c, per)).toBe(signedFc(c, per));
    }
  });
  it("idempotency keys fit the route's limit and differ", () => {
    const a = giftKey();
    expect(a).toMatch(/^gift_[0-9a-f]{32}$/);
    expect(a.length).toBeLessThanOrEqual(76);
    expect(giftKey()).not.toBe(a);
  });
});

describe("conversion preview is the website's arithmetic", () => {
  const rules: FgcConversionRules = {
    version: 7,
    fcToFgc: { rateNum: 97, rateDen: 100, feeBp: 250, feeFlat: 3, minIn: 100, maxIn: 1_000_000, dailyMaxIn: 5_000_000 },
    fgcToFc: { rateNum: 9, rateDen: 10, feeBp: 500, feeFlat: 0, minIn: 50, maxIn: 500_000, dailyMaxIn: 2_000_000 },
  };
  it("on many amounts, both directions", () => {
    for (const d of ["fc_to_fgc", "fgc_to_fc"] as const) {
      for (const amt of [1, 49, 50, 99, 100, 101, 333, 1000, 12_345, 499_999, 500_000, 500_001, 1_000_000, 1_000_001]) {
        expect(previewConversion(rules, d, amt)).toEqual(serverPreview(rules, d, amt));
      }
    }
  });
});

describe("wallet and gift calls hit the website's routes with the Bearer token", () => {
  it("reads", async () => {
    const h = harness({ items: [], next: null });
    await h.api.coinWallet();
    await h.api.coinHistory("c1");
    await h.api.giftGallery();
    await h.api.giftHistory("received");
    await h.api.conversionRules();
    expect(h.calls.map((c) => [c.method, c.url.pathname + c.url.search])).toEqual([
      ["GET", "/api/coin/wallet"],
      ["GET", "/api/coin/history?cursor=c1"],
      ["GET", "/api/gift/gallery"],
      ["GET", "/api/gift/history?box=received"],
      ["GET", "/api/gift/convert"],
    ]);
    expect(h.calls.every((c) => c.auth === "Bearer jwt")).toBe(true);
  });
  it("send, the chat for a gift, and convert carry exactly the fields the routes' schemas read", async () => {
    const h = harness();
    const send = { conversationId: "c", recipientId: null, stickerId: "s", expectedRevision: 2, expectedPriceFgc: 500, quantity: 3, note: "hi", idempotencyKey: "gift_x" };
    await h.api.sendGift(send);
    await h.api.giftConversation("u");
    await h.api.convertCoins({ direction: "fc_to_fgc", amount: 1000, idempotencyKey: "conv_1", expectedVersion: 7 });
    expect(h.calls.map((c) => [c.method, c.url.pathname, c.body])).toEqual([
      ["POST", "/api/gift/send", send],
      ["POST", "/api/gift/conversation", { to: "u" }],
      ["POST", "/api/gift/convert", { direction: "fc_to_fgc", amount: 1000, idempotencyKey: "conv_1", expectedVersion: 7 }],
    ]);
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("app/api/gift/send/route.ts", "utf8");
    const batch = /const batchSchema = ([\s\S]*?)\nconst schema = /.exec(route)?.[1] ?? "";
    expect(batch.length).toBeGreaterThan(100);
    for (const k of Object.keys(send)) expect(batch).toMatch(new RegExp(`\\b${k}:`));
  });
});
