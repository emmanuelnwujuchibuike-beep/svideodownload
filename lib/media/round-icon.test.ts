import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { ICON_SIZE, roundIcon } from "./round-icon";

/* "The profile me button is showing blank" (owner, 2026-12-19): next/og could not read a WebP photo, and the app's
   own uploads are WebP. The picture must come out of every format a profile photo is saved in. */
const photo = (fmt: "webp" | "jpeg" | "png") => sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 200, g: 40, b: 90 } } })[fmt]().toBuffer();

describe("the Me tab's round picture", () => {
  for (const fmt of ["webp", "jpeg", "png"] as const) {
    it(`a ${fmt} photo becomes a ${ICON_SIZE}px round PNG`, async () => {
      const out = await roundIcon(await photo(fmt));
      const img = sharp(out);
      const meta = await img.metadata();
      expect(meta.format).toBe("png");
      expect([meta.width, meta.height]).toEqual([ICON_SIZE, ICON_SIZE]);
      const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
      const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
      expect(alpha(0, 0)).toBe(0); // the corner is cut away
      expect(alpha(ICON_SIZE / 2, ICON_SIZE / 2)).toBe(255); // the face is there
    });
  }
  it("refuses bytes that are not a picture (the route answers 404 and the app keeps its symbol)", async () => {
    await expect(roundIcon(Buffer.from("<!doctype html>not found"))).rejects.toThrow();
  });
});
