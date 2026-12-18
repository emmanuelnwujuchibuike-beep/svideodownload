import { describe, expect, it } from "vitest";

import type { DiscoverVideo } from "./discover";
import { setWatchQueue, takeWatchQueue, watchQueue } from "./watch-queue";

const v = (id: string, file = true) => ({ id, mediaUrl: file ? `https://x/${id}.mp4` : null }) as DiscoverVideo;

describe("the watch page's list", () => {
  it("starts on the tapped video and goes on through the page's order, skipping ones without a file", () => {
    expect(watchQueue("b", [v("a"), v("b"), v("c", false), v("d")]).map((x) => x.id)).toEqual(["b", "d"]);
  });
  it("is empty for a video not in the list (the card then sends just itself)", () => {
    expect(watchQueue("z", [v("a")])).toEqual([]);
  });
  it("is handed over once", () => {
    setWatchQueue("a", [v("a"), v("b")]);
    expect(takeWatchQueue().map((x) => x.id)).toEqual(["a", "b"]);
    expect(takeWatchQueue()).toEqual([]);
  });
});
