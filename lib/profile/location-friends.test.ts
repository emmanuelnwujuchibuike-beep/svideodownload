import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { cleanLocation, LOCATION_VISIBILITIES, LOCATION_VISIBILITY_LABELS, mayViewLocation } from "./location";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** Owner 2026-12-12: location visible to Only me, Friends or Everyone; used for People you may know. */
describe("who can see a location: Only me, Friends, Everyone (0350)", () => {
  it("the three choices and their words", () => {
    expect([...LOCATION_VISIBILITIES]).toEqual(["public", "friends", "private"]);
    expect(LOCATION_VISIBILITY_LABELS).toEqual({ public: "Everyone", friends: "Friends", private: "Only me" });
  });
  it("Friends means friends; Only me means only the member", () => {
    expect(mayViewLocation("friends", { isSelf: false, isFriend: true })).toBe(true);
    expect(mayViewLocation("friends", { isSelf: false, isFriend: false })).toBe(false);
    expect(mayViewLocation("private", { isSelf: false, isFriend: true })).toBe(false);
    expect(mayViewLocation("private", { isSelf: true, isFriend: false })).toBe(true);
    expect(mayViewLocation("public", { isSelf: false, isFriend: false })).toBe(true);
  });
  it("an app still sending the old Followers choice is saved as Friends", () => {
    expect(cleanLocation({ countryCode: "NG", city: "Port Harcourt", visibility: "followers" })?.visibility).toBe("friends");
  });
  it("the migration moves every Followers row to Friends", () => {
    const sql = read("supabase/migrations/0350_location_visibility_friends.sql");
    expect(sql).toContain("update public.member_locations set visibility = 'friends' where visibility = 'followers';");
    expect(sql).toContain("check (visibility in ('public', 'friends', 'private'))");
  });
});

describe("People you may know uses the location — another member's only when PUBLIC", () => {
  const engine = read("lib/social/people/engine.ts");
  it("the viewer's own place is matched; candidates come only from public locations", () => {
    expect(engine).toContain('db.from("member_locations").select("country_code, city").eq("user_id", viewer).maybeSingle()');
    expect(engine).toMatch(/db\.from\("member_locations"\)\.select\("user_id"\)\.eq\("visibility", "public"\)/);
    expect(engine).toContain("sameLocation: nearby.has(id),");
  });
  it("teeth: matching a non-public location would be caught", () => {
    expect(/\.eq\("visibility", "public"\)/.test(engine.replace(/\.eq\("visibility", "public"\)/g, ""))).toBe(false);
  });
});

describe("where it lives in the app", () => {
  // the profile header redesign (owner, 2026-12-16) moved it from its own line into the meta row under the bio, first,
  // with its pin, ahead of the website and the joined date
  it("set right under the username (Identity), shown first in the meta row under the bio", () => {
    expect(read("app/(app)/account/identity/page.tsx")).toMatch(/\{group\("identity"\)\}\s*<\/SettingsGroup>[\s\S]{0,300}<LocationSettings \/>/);
    const hero = read("features/profile/profile-hero.tsx");
    expect(hero).toMatch(/\{bio \? <p[\s\S]{0,700}\{location \? \(\s*<span[^>]*aria-label=\{`Location: \$\{location\}`\}>\s*<MapPin[\s\S]{0,600}\{joined \? \(/);
  });
});
