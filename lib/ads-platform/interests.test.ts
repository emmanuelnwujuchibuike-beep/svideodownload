import { beforeEach, describe, expect, it } from "vitest";

import { byInterest, interestPool, INTERESTS_KEY, interestScore, readInterests, recordSaveInterest, topicsOfAd, topicsOfSave, wordsOf } from "./interests";

/** owner 2026-12-03: "users see ads according to what they download … more ads from the similar things they save". */
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const NOW = Date.parse("2026-12-03T12:00:00Z");

describe("reading a save", () => {
  it("finds topics in the caption, its hashtags (also run-together ones) and the link", () => {
    expect(wordsOf("#OOTD #street_style")).toEqual(expect.arrayContaining(["ootd", "street", "style"]));
    expect(topicsOfSave({ title: "Sunday look 🔥 #ootd #fashionweek", url: "https://www.tiktok.com/@ada/video/1" })[0]).toBe("fashion");
    expect(topicsOfSave({ url: "https://www.youtube.com/watch?v=x", title: "iPhone 17 unboxing and first look" })[0]).toBe("tech");
    expect(topicsOfSave({ url: "https://www.instagram.com/reel/abc/", title: "Party jollof recipe" })[0]).toBe("food");
  });

  it("teeth: a save with nothing to go on adds nothing", () => {
    expect(topicsOfSave({ url: "https://t.me/c/1/2", title: "VID_2041" })).toEqual([]);
    expect(recordSaveInterest({ title: "IMG_0001" }, NOW)).toEqual([]);
    expect(store.has(INTERESTS_KEY)).toBe(false);
  });
});

describe("the device profile", () => {
  it("adds up saves and halves every 14 days", () => {
    recordSaveInterest({ title: "#ootd outfit" }, NOW);
    recordSaveInterest({ title: "new sneakers #fashion" }, NOW);
    expect(readInterests(NOW).fashion).toBe(2);
    expect(readInterests(NOW + 14 * 86_400_000).fashion).toBeCloseTo(1, 3);
  });
});

describe("ads follow the profile, and every ad still reaches people", () => {
  const ads = [
    { cr: "a", tp: topicsOfAd({ headline: "Cheap flights to Dubai", sponsor: "FlyNow" }) },
    { cr: "b", tp: topicsOfAd({ headline: "New season dresses and shoes", sponsor: "Ada Boutique" }) },
    { cr: "c", tp: topicsOfAd({ headline: "Learn coding in 30 days", url: "https://code.example/course" }) },
  ];
  const fashionFan = { fashion: 3 };

  it("an ad's topics come from its words and its link", () => {
    expect(ads[1]!.tp).toContain("fashion");
    expect(ads[0]!.tp).toContain("travel");
  });

  it("banners and Apps Studio: matching ads first, none removed", () => {
    expect(byInterest(ads, fashionFan).map((a) => a.cr)).toEqual(["b", "a", "c"]);
    expect(byInterest(ads, {}).map((a) => a.cr)).toEqual(["a", "b", "c"]);
    expect(interestScore(ads[0]!, fashionFan)).toBe(0);
  });

  it("moments: the matching ads are chosen more often, the others still get their share", () => {
    expect(interestPool(ads, fashionFan, () => 0.1).map((a) => a.cr)).toEqual(["b"]);
    expect(interestPool(ads, fashionFan, () => 0.9).map((a) => a.cr)).toEqual(["a", "b", "c"]);
    // teeth: no history or no match changes nothing
    expect(interestPool(ads, {}, () => 0.1)).toHaveLength(3);
    expect(interestPool(ads, { cars: 5 }, () => 0.1)).toHaveLength(3);
  });
});
