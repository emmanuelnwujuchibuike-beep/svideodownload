import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { FrenzsaveClient } from "./client";
import { FrenzsaveError } from "./error";
import { FrenzsaveTransport } from "./transport";

/** The home feed and its rails: they only call action(), so they hold the transport, not the whole client. */
const HOME_PATH = [
  "features/feed/smart-feed.tsx",
  "features/app-shell/dashboard/featured-hero.tsx",
  "features/app-shell/dashboard/trending-reels.tsx",
  "lib/social/repost-store.ts",
  "features/reels/reels-feed.tsx",
  "features/friends/discovery-deck.tsx",
];

describe("the SDK transport on its own", () => {
  it("is what the client is built on", () => {
    expect(new FrenzsaveClient({ baseUrl: "https://x.test" })).toBeInstanceOf(FrenzsaveTransport);
  });

  it("sends auth and the client tag, and turns a refusal into FrenzsaveError", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "Nope." }), { status: 403 }));
    const t = new FrenzsaveTransport({ baseUrl: "https://x.test/", getToken: () => "tok", client: "web", fetch: fetch as unknown as typeof globalThis.fetch });
    await expect(t.action("/api/thing", { method: "POST", body: { a: 1 } })).rejects.toMatchObject({ message: "Nope.", status: 403 });
    await expect(t.action("/api/thing", { method: "POST", body: {} })).rejects.toBeInstanceOf(FrenzsaveError);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://x.test/api/thing");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok", "X-Client": "web" });
  });

  it("never pulls in the client (or the client is back in /home's first load)", () => {
    expect(readFileSync("lib/sdk/transport.ts", "utf8")).not.toMatch(/from "\.\/client"/);
    expect(readFileSync("lib/sdk/browser-actions.ts", "utf8")).not.toMatch(/from "\.\/client"|from "@\/lib\/supabase\/client"/);
  });

  it("is what the home path imports", () => {
    for (const f of HOME_PATH) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toMatch(/from "@\/lib\/sdk\/browser-actions"/);
      expect(src, f).not.toMatch(/from "@\/lib\/sdk\/browser"|import \{[^}]*\b(getApi|FrenzsaveClient)\b[^}]*\} from "@\/lib\/sdk"/);
    }
  });
});
