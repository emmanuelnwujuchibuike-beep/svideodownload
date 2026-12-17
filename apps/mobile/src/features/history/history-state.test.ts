import { describe, expect, it } from "vitest";

import {
  addRecord,
  clearAll,
  parseStored,
  remove,
  update,
  visible,
  type HistoryRecord,
} from "./history-state";

let n = 0;
const rec = (over: Partial<HistoryRecord> = {}): HistoryRecord => ({
  id: `r${++n}`,
  url: "https://vt.tiktok.com/a",
  formatId: "720",
  kind: "video",
  title: "Clip",
  platformName: "TikTok",
  thumbnail: null,
  label: "720p",
  savedAt: "2026-12-17T21:00:00Z",
  status: "saved",
  favorite: false,
  private: false,
  ...over,
});

describe("addRecord", () => {
  it("puts the newest first and never duplicates a download, keeping its favourite and Private marks", () => {
    const first = rec({ favorite: true, private: true });
    const list = addRecord([rec({ url: "https://x/other" })], first);
    const again = addRecord(list, rec({ title: "Clip (again)" }));
    expect(again).toHaveLength(2);
    expect(again[0]).toMatchObject({
      id: first.id,
      title: "Clip (again)",
      favorite: true,
      private: true,
    });
  });
  it("is never trimmed on its own", () => {
    let list: HistoryRecord[] = [];
    for (let i = 0; i < 500; i++)
      list = addRecord(list, rec({ url: `https://x/${i}` }));
    expect(list).toHaveLength(500);
  });
});

describe("visible", () => {
  const list = [
    rec({ url: "https://x/1", title: "Beach day" }),
    rec({ url: "https://x/2", kind: "image", favorite: true }),
    rec({ url: "https://x/3", status: "failed" }),
    rec({ url: "https://x/4", private: true, favorite: true, title: "Secret" }),
  ];
  it("keeps Private records out of every other tab", () => {
    for (const tab of ["recent", "favorites", "failed"] as const)
      expect(
        visible(list, { tab, kind: "all", query: "" }).some((r) => r.private),
      ).toBe(false);
    expect(
      visible(list, { tab: "private", kind: "all", query: "" }).map(
        (r) => r.title,
      ),
    ).toEqual(["Secret"]);
  });
  it("filters by tab, kind and search", () => {
    expect(
      visible(list, { tab: "favorites", kind: "all", query: "" }),
    ).toHaveLength(1);
    expect(
      visible(list, { tab: "failed", kind: "all", query: "" }),
    ).toHaveLength(1);
    expect(
      visible(list, { tab: "recent", kind: "image", query: "" }),
    ).toHaveLength(1);
    expect(
      visible(list, { tab: "recent", kind: "all", query: "beach" })[0]?.title,
    ).toBe("Beach day");
  });
});

describe("changes", () => {
  it("favourites, moves to Private, removes, and Clear all keeps Private", () => {
    const a = rec({ url: "https://x/a" });
    const b = rec({ url: "https://x/b" });
    let list = update([a, b], a.id, { favorite: true, private: true });
    expect(list[0]).toMatchObject({ favorite: true, private: true });
    expect(clearAll(list).map((r) => r.id)).toEqual([a.id]);
    expect(clearAll(list, true)).toEqual([]);
    list = remove(list, [b.id]);
    expect(list.map((r) => r.id)).toEqual([a.id]);
  });
});

describe("parseStored", () => {
  it("survives an empty, damaged or foreign file", () => {
    expect(parseStored(null)).toEqual([]);
    expect(parseStored("{not json")).toEqual([]);
    expect(parseStored(JSON.stringify([{ nope: 1 }, rec()])).length).toBe(1);
  });
});
