import { describe, expect, it } from "vitest";

import { MESSAGES } from "./link-check";
import {
  fileNameFor,
  pickFormat,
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
