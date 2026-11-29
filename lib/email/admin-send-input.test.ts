import { describe, expect, it } from "vitest";

import { chunk, cleanSenderName, dedupeByEmail, fromLine, InstantEmailInput, safeLink, validLocalPart } from "./admin-send-input";

const ID = "3f0e6c1a-8b2d-4c5e-9f10-123456789abc";
const base = { sendId: ID, from: { local: "hello", name: "Frenz" }, audience: { mode: "all" }, subject: "Big news", body: "We shipped a thing." };

describe("instant email sender", () => {
  it("is always on frenzsave.com — hello, support and a custom name", () => {
    expect(fromLine("hello", "Frenz")).toBe("Frenz <hello@frenzsave.com>");
    expect(fromLine("support", "Frenz Support")).toBe("Frenz Support <support@frenzsave.com>");
    expect(fromLine("News.Team", "Frenz")).toBe("Frenz <news.team@frenzsave.com>");
  });

  it("refuses another domain, injection and malformed names", () => {
    for (const bad of ["evil@gmail.com", "a b", "", ".hello", "hello.", "he..llo", "x>", "hello\r\nBcc:x", "a".repeat(41)]) {
      expect(validLocalPart(bad.toLowerCase())).toBe(false);
      expect(fromLine(bad, "Frenz")).toBeNull();
    }
  });

  it("strips From-line breakers out of the display name", () => {
    expect(cleanSenderName('Frenz" <x@evil.com>')).toBe("Frenz x@evil.com");
    expect(cleanSenderName("\r\n")).toBe("Frenz");
  });
});

describe("instant email input", () => {
  it("accepts the three audiences", () => {
    expect(InstantEmailInput.safeParse(base).success).toBe(true);
    expect(InstantEmailInput.safeParse({ ...base, audience: { mode: "members", userIds: [ID] } }).success).toBe(true);
    expect(InstantEmailInput.safeParse({ ...base, audience: { mode: "one", email: "ada@example.com" } }).success).toBe(true);
  });

  it("refuses a single send with nobody, an empty pick, an unknown field and a bad sender", () => {
    expect(InstantEmailInput.safeParse({ ...base, audience: { mode: "one" } }).success).toBe(false);
    expect(InstantEmailInput.safeParse({ ...base, audience: { mode: "members", userIds: [] } }).success).toBe(false);
    expect(InstantEmailInput.safeParse({ ...base, to: "x@y.com" }).success).toBe(false);
    expect(InstantEmailInput.safeParse({ ...base, from: { local: "me@gmail.com", name: "x" } }).success).toBe(false);
    expect(InstantEmailInput.safeParse({ ...base, sendId: "not-a-uuid" }).success).toBe(false);
  });

  it("allows only in-app or https button links", () => {
    expect(safeLink("/ai")).toBe(true);
    expect(safeLink("https://frenzsave.com/earn")).toBe(true);
    for (const bad of ["javascript:alert(1)", "//evil.com", "http://x.com", '/a"onclick=x', "https://x.com/<b>"]) expect(safeLink(bad)).toBe(false);
  });
});

describe("batching", () => {
  it("splits into Resend's 100-email batches", () => {
    expect(chunk(Array.from({ length: 250 }, (_, i) => i), 100).map((c) => c.length)).toEqual([100, 100, 50]);
  });

  it("emails each inbox once, whatever its case", () => {
    const out = dedupeByEmail([{ email: "Ada@Example.com" }, { email: "ada@example.com" }, { email: "not-an-email" }, { email: "bo@example.com" }]);
    expect(out.map((r) => r.email)).toEqual(["Ada@Example.com", "bo@example.com"]);
  });
});
