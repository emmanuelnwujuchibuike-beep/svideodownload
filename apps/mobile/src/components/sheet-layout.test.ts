import { describe, expect, it } from "vitest";

import { SHEET_TOP_GAP, sheetLayout } from "./sheet-layout";

/* Owner 2026-12-18 (screenshot): typing in the Reels comment sheet pushed it under the status bar, with a strip of
   the video between the comment box and the keyboard. */
const iphone = { windowHeight: 844, topInset: 47, bottomInset: 34, ios: true, gap: 16 };

describe("a sheet with the keyboard up", () => {
  it("never rises above the status bar", () => {
    const l = sheetLayout({ ...iphone, tall: true, keyboard: 336 });
    const sheetTop = iphone.windowHeight - (l.height as number);
    expect(sheetTop).toBeGreaterThanOrEqual(iphone.topInset + SHEET_TOP_GAP);
    expect(l.minHeight).toBeUndefined(); // the 70% minimum is what pushed it up
  });
  it("sits right on the keyboard: its own colour behind it, no home-indicator gap", () => {
    const l = sheetLayout({ ...iphone, tall: true, keyboard: 336 });
    expect(l.spacer).toBe(336);
    expect(l.paddingBottom).toBe(iphone.gap);
    expect(l.paddingBottom).toBeLessThan(iphone.bottomInset);
  });
  it("Android: the window shrinks for the keyboard, so no spacer (it would count it twice)", () => {
    expect(sheetLayout({ ...iphone, ios: false, tall: true, keyboard: 300 }).spacer).toBe(0);
  });
  it("keyboard down: as before", () => {
    const l = sheetLayout({ ...iphone, tall: true, keyboard: 0 });
    expect(l).toMatchObject({ spacer: 0, paddingBottom: 34, minHeight: "70%", maxHeight: "88%" });
  });
  it("the check has teeth: the old sizing (70% tall, lifted by the keyboard) went under the status bar", () => {
    const oldTop = iphone.windowHeight - (0.7 * iphone.windowHeight + 336);
    expect(oldTop).toBeLessThan(iphone.topInset + SHEET_TOP_GAP);
  });
});
