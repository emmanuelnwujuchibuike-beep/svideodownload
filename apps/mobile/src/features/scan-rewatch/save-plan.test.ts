import { describe, expect, it } from "vitest";

import { MESSAGES } from "./link-check";
import {
  batchLabel,
  pickItems,
  fileNameFor,
  pickFormat,
  saveProgress,
  saveErrorMessage,
  type SaveFormat,
} from "./save-plan";

const f = (
  kind: SaveFormat["kind"],
  formatId: string,
  ext = "mp4",
): SaveFormat => ({ kind, formatId, label: formatId, ext, filesize: null });

describe("pickFormat", () => {
  it("takes the first video, then an image, then anything, and nothing from nothing", () => {
    expect(
      pickFormat([f("audio", "a"), f("video", "1080"), f("video", "720")])
        ?.formatId,
    ).toBe("1080");
    expect(
      pickFormat([f("audio", "a"), f("image", "img", "jpg")])?.formatId,
    ).toBe("img");
    expect(pickFormat([f("audio", "a", "m4a")])?.formatId).toBe("a");
    expect(pickFormat([])).toBeNull();
  });
});

describe("fileNameFor", () => {
  it("keeps a plain extension and drops anything odd", () => {
    expect(fileNameFor("ab-12", f("video", "720", "MP4"))).toBe(
      "frenz-ab-12.mp4",
    );
    expect(fileNameFor("x/../y", f("image", "i", "jpg?x=1"))).toBe(
      "frenz-xy.jpg",
    );
  });
});

describe("saveErrorMessage", () => {
  it("a 403 (the admin switch is off) shows the app's own sentence, word for word", () => {
    expect(saveErrorMessage(new Error("UnableToDownload: status 403"))).toBe(
      MESSAGES.thirdParty,
    );
  });
  it("names the limit and sign-in, and falls back plainly", () => {
    expect(saveErrorMessage(new Error("status 429"))).toMatch(/limit/);
    expect(saveErrorMessage(new Error("status 401"))).toMatch(/Sign in/);
    expect(saveErrorMessage(new Error("socket closed"))).toMatch(/didn't save/);
  });
});

describe("saveProgress", () => {
  it("uses the real size when the server sends it", () => {
    expect(saveProgress(5_242_880, 10_485_760, null)).toEqual({
      fraction: 0.5,
      label: "Saving… 50% · 5.0 MB of 10 MB",
    });
  });
  it("falls back to the preview's estimate, and says it's an estimate", () => {
    expect(saveProgress(1_048_576, -1, 4_194_304)).toEqual({
      fraction: 0.25,
      label: "Saving… 25% · 1.0 MB of about 4.0 MB",
    });
  });
  it("never claims 100% before the file is in Photos, and never invents a percentage", () => {
    expect(saveProgress(9_000_000, -1, 4_194_304).fraction).toBe(0.99);
    expect(saveProgress(2_097_152, 0, null)).toEqual({
      fraction: null,
      label: "Saving… 2.0 MB",
    });
  });
});

describe("pickItems (a link with several posts saves every one)", () => {
  const f = (formatId: string, kind: "video" | "image" | "audio", separate = false) => ({ formatId, kind, label: formatId, ext: kind === "image" ? "jpg" : "mp4", filesize: null, separate });
  it("a story or carousel the server marked separate: every item", () => {
    expect(pickItems([f("s1", "video", true), f("s2", "image", true), f("s3", "video", true)]).map((x) => x.formatId)).toEqual(["s1", "s2", "s3"]);
  });
  it("qualities of one video are ONE item, never the same video four times", () => {
    expect(pickItems([f("1080", "video"), f("720", "video"), f("audio", "audio")]).map((x) => x.formatId)).toEqual(["1080"]);
  });
  it("a post of several photos: each photo", () => {
    expect(pickItems([f("p1", "image"), f("p2", "image")]).map((x) => x.formatId)).toEqual(["p1", "p2"]);
  });
  it("a single separate item is just the post; nothing at all is nothing", () => {
    expect(pickItems([f("s1", "image", true), f("720", "video")]).map((x) => x.formatId)).toEqual(["720"]);
    expect(pickItems([])).toEqual([]);
  });
  it("batch line counts items only when there are several", () => {
    expect(batchLabel(1, 5, "Saving… 40%")).toBe("2 of 5 · Saving… 40%");
    expect(batchLabel(0, 1, "Saving…")).toBe("Saving…");
  });
});
