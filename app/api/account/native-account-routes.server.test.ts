import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/*
  The account and profile settings the native app shows (Edit profile, Privacy, Notifications, Online status,
  Stories, Blocking, Download your data, Delete account) call these routes with a Bearer token and no cookie.
  If one goes back to resolving the member from the cookie alone, the app's screen silently stops saving.
  Checked against a bad fixture first, so the scan can fail.
*/
const NATIVE_ACCOUNT_ROUTES = [
  "app/api/profile/route.ts",
  "app/api/profile/details/route.ts",
  "app/api/profile/location/route.ts",
  "app/api/notification-settings/route.ts",
  "app/api/notification-settings/suggestions/route.ts",
  "app/api/privacy/route.ts",
  "app/api/privacy/muted-commenters/route.ts",
  "app/api/presence-status/route.ts",
  "app/api/presence/schedules/route.ts",
  "app/api/home-preferences/route.ts",
  "app/api/account/delete/route.ts",
  "app/api/account/export/route.ts",
  "app/api/stories/settings/route.ts",
  "app/api/stories/hidden/route.ts",
  "app/api/discovery/settings/route.ts",
  "app/api/block/[id]/route.ts",
];

function cookieOnly(source: string): boolean {
  return /await createClient\(\);\s*\n\s*const \{\s*\n?\s*data: \{ user \}/.test(source) || /createClient\(\)[\s\S]{0,120}auth\.getUser\(\)/.test(source);
}
function acceptsBearer(source: string): boolean {
  return /getRequestSupabase\(request\)|getRequestUser\(request\)|getSessionUser\(request\)/.test(source);
}

describe("account routes the native app calls accept its Bearer sign-in", () => {
  it("teeth: a cookie-only route is caught", () => {
    const bad = `const supabase = await createClient();\n  const {\n    data: { user },\n  } = await supabase.auth.getUser();`;
    expect(cookieOnly(bad)).toBe(true);
    expect(acceptsBearer(bad)).toBe(false);
  });

  it.each(NATIVE_ACCOUNT_ROUTES)("%s", (rel) => {
    const file = path.join(process.cwd(), rel);
    expect(fs.existsSync(file)).toBe(true);
    const src = fs.readFileSync(file, "utf8");
    expect(cookieOnly(src)).toBe(false);
    expect(acceptsBearer(src)).toBe(true);
  });
});
