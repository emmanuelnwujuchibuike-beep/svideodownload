import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { cleanHandle, draftError, fullWebsite, HANDLE_RE, profileChanges, type ProfileDraft } from "./profile-edit";

const base: ProfileDraft = {
  name: "Ada",
  handle: "ada",
  bio: "",
  website: "",
  status: "",
  mood: null,
  accent: null,
  visibility: "public",
};

describe("profile edit rules", () => {
  it("uses the server's username rule", () => {
    const server = readFileSync(resolve(__dirname, "../../../../../lib/social/profile-url.ts"), "utf8");
    expect(server).toContain(`export const HANDLE_RE = /${HANDLE_RE.source}/;`);
  });

  it("sends nothing when nothing changed, even with stray spaces", () => {
    expect(profileChanges(base, { ...base, name: " Ada ", handle: "@ADA" })).toEqual({});
  });

  it("sends only what changed, in the server's names", () => {
    expect(
      profileChanges(base, { ...base, status: "Shipping", mood: "Focused", visibility: "followers", website: "ada.dev" }),
    ).toEqual({ status: "Shipping", mood: "Focused", visibility: "followers", website: "https://ada.dev" });
  });

  it("clears a field with null", () => {
    expect(profileChanges({ ...base, bio: "hi", accent: "rose" }, { ...base, bio: "  ", accent: null })).toEqual({ bio: null, accent: null });
  });

  it("cleans a typed username and rejects a bad one", () => {
    expect(cleanHandle(" @New_Name ")).toBe("new_name");
    expect(draftError({ ...base, handle: "ab" })).toMatch(/3–20/);
    expect(draftError({ ...base, handle: "has-dash" })).toMatch(/3–20/);
    expect(draftError({ ...base, handle: "good_one" })).toBeNull();
  });

  it("adds https to a bare website only", () => {
    expect(fullWebsite("x.io")).toBe("https://x.io");
    expect(fullWebsite("http://x.io")).toBe("http://x.io");
    expect(fullWebsite(" ")).toBe("");
  });
});
