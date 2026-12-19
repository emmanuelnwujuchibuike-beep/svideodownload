import { describe, expect, it } from "vitest";

import { igFormats, threadsFormats } from "./apify-instagram";

/*
  Owner 2026-12-19: "apps don't save links with multiple posts, it only pick the first one". A carousel's slides came
  back unflagged, so the app's save plan (pickItems) and the website's batch (itemsFromMetadata) both read a carousel
  holding a video as ONE video post and kept only that video. The slides must arrive as separate items.
*/
const v = (n: number) => `https://cdn.example/v${n}.mp4`;
const p = (n: number) => `https://cdn.example/p${n}.jpg`;

/** The rule both downloaders share: >1 separate items → all of them; else one video, else every image. */
function itemsOf(formats: { kind: string; isSeparateItem?: boolean }[]) {
  const separate = formats.filter((f) => f.isSeparateItem);
  if (separate.length > 1) return separate;
  const video = formats.find((f) => f.kind === "video");
  if (video) return [video];
  return formats.filter((f) => f.kind === "image");
}

describe("Instagram carousel → every slide", () => {
  it("a mixed carousel is one separate item per slide, each with its own poster", () => {
    const { formats } = igFormats({
      displayUrl: p(0),
      childPosts: [{ videoUrl: v(1), displayUrl: p(1) }, { displayUrl: p(2) }, { videoUrl: v(3), displayUrl: p(3) }],
    });
    expect(formats.map((f) => f.formatId)).toEqual(["vid-0", "img-1", "vid-2"]);
    expect(formats.every((f) => f.isSeparateItem)).toBe(true);
    expect(formats.map((f) => f.thumbnail)).toEqual([p(1), p(2), p(3)]);
    expect(itemsOf(formats)).toHaveLength(3);
  });

  it("teeth: the same slides unflagged collapse to the first video (the reported bug)", () => {
    const { formats } = igFormats({ childPosts: [{ videoUrl: v(1) }, { displayUrl: p(2) }, { videoUrl: v(3) }] });
    const stripped = formats.map(({ isSeparateItem: _drop, ...f }) => f);
    expect(itemsOf(stripped)).toHaveLength(1);
  });

  it("a single post stays one item with no separate flag", () => {
    const { formats } = igFormats({ videoUrl: v(1), displayUrl: p(1) });
    expect(formats).toHaveLength(1);
    expect(formats[0]!.isSeparateItem).toBeUndefined();
    expect(formats[0]!.formatId).toBe("best");
  });
});

describe("Threads video + photos → every piece", () => {
  it("flags the video and its photos as separate items", () => {
    const formats = threadsFormats({ media_type: "VIDEO", media_urls: [v(1), p(2), p(3)] });
    expect(formats).toHaveLength(3);
    expect(formats.every((f) => f.isSeparateItem)).toBe(true);
  });

  it("a lone video is not flagged", () => {
    const formats = threadsFormats({ media_type: "VIDEO", media_urls: [v(1)] });
    expect(formats).toHaveLength(1);
    expect(formats[0]!.isSeparateItem).toBeUndefined();
  });
});
