import { describe, expect, it } from "vitest";

import { chatTime, clockTime, compactCount, relativeTime } from "./format";

const now = new Date("2026-12-17T18:00:00");

describe("format", () => {
  it("relative time", () => {
    expect(relativeTime("2026-12-17T17:59:30", now)).toBe("now");
    expect(relativeTime("2026-12-17T17:55:00", now)).toBe("5m");
    expect(relativeTime("2026-12-17T15:00:00", now)).toBe("3h");
    expect(relativeTime("2026-12-15T18:00:00", now)).toBe("2d");
    expect(relativeTime("2026-07-30T10:00:00", now)).toBe("30 Jul");
    expect(relativeTime("2025-07-30T10:00:00", now)).toBe("30 Jul 2025");
    expect(relativeTime("not a date", now)).toBe("");
  });
  it("chat time", () => {
    expect(chatTime("2026-12-17T09:05:00", now)).toBe("09:05");
    expect(chatTime("2026-12-16T23:00:00", now)).toBe("Yesterday");
    expect(clockTime("2026-12-16T23:07:00")).toBe("23:07");
  });
  it("compact counts never round up past the real number", () => {
    expect(compactCount(999)).toBe("999");
    expect(compactCount(1250)).toBe("1.2K");
    expect(compactCount(1999)).toBe("1.9K");
    expect(compactCount(12_900)).toBe("12K");
    expect(compactCount(1_550_000)).toBe("1.5M");
    expect(compactCount(-3)).toBe("0");
  });
});
