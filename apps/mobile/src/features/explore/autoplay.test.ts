import { afterEach, describe, expect, it, vi } from "vitest";

import { PREVIEW_MS, previewingNow, setRunning, setVisible } from "./autoplay";

/* Owner 2026-12-19: "the grid in explore should auto play one after the order". */
describe("Explore's grid plays one card at a time, in order", () => {
  afterEach(() => {
    setRunning(false);
    setVisible([]);
    vi.useRealTimers();
  });
  it("the first card on screen plays, then the next, and it wraps round", () => {
    vi.useFakeTimers();
    setVisible(["a", "b", "c"]);
    setRunning(true);
    expect(previewingNow()).toBe("a");
    vi.advanceTimersByTime(PREVIEW_MS);
    expect(previewingNow()).toBe("b");
    vi.advanceTimersByTime(PREVIEW_MS * 2);
    expect(previewingNow()).toBe("a");
  });
  it("scrolling keeps the playing card if it's still on screen, else moves to the first one shown", () => {
    vi.useFakeTimers();
    setVisible(["a", "b"]);
    setRunning(true);
    vi.advanceTimersByTime(PREVIEW_MS);
    setVisible(["b", "c"]);
    expect(previewingNow()).toBe("b");
    setVisible(["d", "e"]);
    expect(previewingNow()).toBe("d");
  });
  it("nothing plays while Explore is off screen", () => {
    setVisible(["a"]);
    setRunning(true);
    setRunning(false);
    expect(previewingNow()).toBeNull();
  });
});
