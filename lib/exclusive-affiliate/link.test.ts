import { describe, expect, it } from "vitest";

import { isReservedHandle, isTopLevelHandle } from "@/lib/social/profile-url";

import { creatorLinkPath, isClickId, isXaffCode, ownLinkPath, parseXrefCookie, withXref, withXrefParam, XREF_COOKIE_MAX, xrefFromSearch } from "./link";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("Exclusive affiliate links", () => {
  it("codes are the database's 8-character alphabet only", () => {
    expect(isXaffCode("ab2cd9xz")).toBe(true);
    for (const bad of ["ABCDEFGH", "abc", "abcdefgh1", "abcdefg0", "abcdefgl", "abcd-fgh", "", null]) expect(isXaffCode(bad)).toBe(false);
  });

  it("D1: the permanent own link, and a link per opted-in creator", () => {
    expect(ownLinkPath("ab2cd9xz")).toBe("/x/ab2cd9xz");
    expect(creatorLinkPath("ab2cd9xz", "@Chris_1")).toBe("/x/ab2cd9xz/chris_1");
    // /x is an app route: never a profile
    expect(isReservedHandle("x")).toBe(true);
    expect(isTopLevelHandle("x")).toBe(false);
  });

  it("the cookie keeps the latest click first, valid ids only, bounded", () => {
    expect(parseXrefCookie(`${A}.junk.${B}`)).toEqual([A, B]);
    expect(withXref(A, B)).toBe(`${B}.${A}`);
    expect(withXref(`${B}.${A}`, A)).toBe(`${A}.${B}`);
    let v = "";
    for (let i = 0; i < 9; i++) v = withXref(v, `00000000-0000-4000-8000-00000000000${i}`);
    expect(parseXrefCookie(v)).toHaveLength(XREF_COOKIE_MAX);
    expect(withXref(A, "not-an-id")).toBe(A);
  });

  it("xref rides on same-site paths only, keeping other parameters", () => {
    expect(withXrefParam("/chris?tab=sub", A)).toBe(`/chris?tab=sub&xref=${A}`);
    expect(withXrefParam("/chris?tab=sub&xref=old", A)).toBe(`/chris?tab=sub&xref=${A}`);
    expect(withXrefParam("//evil.com/x", A)).toBe("//evil.com/x");
    expect(withXrefParam("https://evil.com", A)).toBe("https://evil.com");
    expect(withXrefParam("/chris", "nope")).toBe("/chris");
    expect(xrefFromSearch(`?tab=sub&xref=${A.toUpperCase()}`)).toBe(A);
    expect(xrefFromSearch("?xref=<script>")).toBeNull();
    expect(isClickId(A)).toBe(true);
  });
});
