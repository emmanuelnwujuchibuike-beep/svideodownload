import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { StoreProduct } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { categoriesOf, faceValueText, filterProducts, STAGE_TEXT } from "./store-spec";

// the website's own list of order stages (read as text: the app's CI has no website packages)
const OUTCOME = readFileSync(resolve(__dirname, "../../../../../lib/store/outcome.ts"), "utf8");

describe("store stages", () => {
  it("has words for every stage the server can answer, and no others", () => {
    const m = /export type OrderStage = ([^;]+);/.exec(OUTCOME);
    expect(m).not.toBeNull();
    const server = [...(m?.[1] ?? "").matchAll(/"(\w+)"/g)].map((x) => x[1]).sort();
    expect(server.length).toBeGreaterThan(3);
    expect(Object.keys(STAGE_TEXT).sort()).toEqual(server);
  });
});

const p = (over: Partial<StoreProduct>): StoreProduct => ({ id: "1", name: "Netflix", brand: "Netflix", category: "Streaming", faceValueMinor: 1500, faceCurrency: "USD", redemptionCountry: null, instructions: null, priceCents: 1600, imageUrl: null, ...over });

describe("store helpers", () => {
  it("formats a face value", () => {
    expect(faceValueText(5000, "USD")).toBe("50.00 USD");
    expect(faceValueText(null, "USD")).toBeNull();
  });
  it("lists categories in order and filters by category and search", () => {
    const list = [p({ id: "a" }), p({ id: "b", name: "Steam", brand: "Valve", category: "Gaming" }), p({ id: "c", name: "Spotify", category: "Streaming" })];
    expect(categoriesOf(list)).toEqual(["Streaming", "Gaming"]);
    expect(filterProducts(list, "Streaming", "").map((x) => x.id)).toEqual(["a", "c"]);
    expect(filterProducts(list, null, "valve").map((x) => x.id)).toEqual(["b"]);
  });
});
