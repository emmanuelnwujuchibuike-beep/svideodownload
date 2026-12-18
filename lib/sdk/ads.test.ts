import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { FrenzsaveClient } from "./index";

/* The app's ad campaign calls: the website's advertiser routes, the body keys each route really reads, the Bearer token,
   and the wallet rail (region "world") — never an amount. */

function harness(json: unknown) {
  const calls: { url: URL; method: string; body: Record<string, unknown> | undefined; auth: string | null }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: new URL(String(url)), method: init?.method ?? "(none)", body: init?.body ? JSON.parse(String(init.body)) : undefined, auth: new Headers(init?.headers).get("authorization") });
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { api: new FrenzsaveClient({ baseUrl: "https://frenz.test", getToken: () => "jwt", fetch: fetchImpl as unknown as typeof fetch, client: "ios" }), calls };
}

/** The `body.<key>` names a route handler reads. */
const bodyKeysOf = (file: string, from = 0, to?: number) => {
  const src = readFileSync(file, "utf8").slice(from, to);
  return [...new Set([...src.matchAll(/body\.(\w+)/g)].map((m) => m[1]!))];
};
const draftPost = () => {
  const src = readFileSync("app/api/ads/advertiser/draft/route.ts", "utf8");
  return bodyKeysOf("app/api/ads/advertiser/draft/route.ts", 0, src.indexOf("export function DELETE"));
};

describe("ad campaigns", () => {
  it("every key the app sends is one the route reads", async () => {
    const { api, calls } = harness({ campaignId: "c1" });
    await api.saveAdDraft({ campaignId: null, formatCode: "F", placementCodes: ["p"], durationId: "d", name: "n", businessName: "b" });
    await api.adUploadTicket({ campaignId: "c1", mediaType: "image", mimeType: "image/jpeg", sizeBytes: 10 });
    await api.finalizeAdUpload("cr1");
    await api.submitAdCampaign({ campaignId: "c1", name: "n", businessName: "b", headline: "h", description: "d", destinationUrl: "https://x.test", rulesAccepted: true, rulesVersion: "v", referralCode: null, deviceId: null, fingerprint: null });
    await api.payAdCampaign({ campaignId: "c1", quoteId: "q1", wallet: true });
    await api.setAdCampaignPaused({ campaignId: "c1", pause: true, version: 3 });
    const read: Record<string, string[]> = {
      "/api/ads/advertiser/draft": draftPost(),
      "/api/ads/advertiser/upload": bodyKeysOf("app/api/ads/advertiser/upload/route.ts"),
      "/api/ads/advertiser/upload/finalize": bodyKeysOf("app/api/ads/advertiser/upload/finalize/route.ts"),
      "/api/ads/advertiser/submit": bodyKeysOf("app/api/ads/advertiser/submit/route.ts"),
      "/api/ads/payment/create": bodyKeysOf("app/api/ads/payment/create/route.ts"),
      "/api/ads/advertiser/manage": bodyKeysOf("app/api/ads/advertiser/manage/route.ts"),
    };
    for (const c of calls) {
      expect([c.method, c.auth], c.url.pathname).toEqual(["POST", "Bearer jwt"]);
      const keys = read[c.url.pathname];
      expect(keys, c.url.pathname).toBeDefined();
      for (const k of Object.keys(c.body ?? {})) expect(keys, `${c.url.pathname} reads ${k}`).toContain(k);
    }
    // the submit sends everything the route reads (a missing one would be read as empty and refused)
    expect(Object.keys(calls[3]!.body!).sort()).toEqual(read["/api/ads/advertiser/submit"]!.sort());
  });

  it("pays from the wallet with region world, and never sends an amount", async () => {
    const { api, calls } = harness({ reference: "r1" });
    await api.payAdCampaign({ campaignId: "c1", quoteId: "q1", wallet: true });
    await api.payAdCampaign({ campaignId: "c1", quoteId: "q1", wallet: false });
    expect(calls[0]!.body).toEqual({ campaignId: "c1", quoteId: "q1", region: "world" });
    expect(calls[1]!.body).toEqual({ campaignId: "c1", quoteId: "q1" });
    // the server maps "world" to the wallet rail
    expect(readFileSync("app/api/ads/payment/create/route.ts", "utf8")).toMatch(/region === "world" \? "wallet"/);
  });

  it("reads a payment and discards a draft on their routes", async () => {
    const { api, calls } = harness({ reference: "r 1", state: "live", campaigns: [] });
    await api.adPayment("r 1");
    await api.discardAdDraft("c1");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(["GET /api/ads/payment/r%201", "DELETE /api/ads/advertiser/draft"]);
  });

  it("the key reader has teeth", () => {
    expect(draftPost()).toContain("formatCode");
    expect(draftPost()).not.toContain("amount");
    expect(bodyKeysOf("app/api/ads/payment/create/route.ts")).not.toContain("total");
  });
});
