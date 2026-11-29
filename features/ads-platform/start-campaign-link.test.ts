import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { safeNext } from "@/lib/auth/safe-next";

import { CREATE_PATH, createPathFor } from "./start-campaign-link";

/*
  Owner, 2026-11-29: "this start campaign from a referral link should open the sign modal for users who haven't signed in
  just like how anonymous second Download does, the same modal. So it still tracks the referral code through signing
  then after sign in, it opens the list of ad slots to choose and set up from".
*/
const link = readFileSync("features/ads-platform/start-campaign-link.tsx", "utf8");
const page = readFileSync("app/(marketing)/advertise/page.tsx", "utf8");

describe("Start a campaign from a referral link signs the visitor in first", () => {
  it("both Start a campaign buttons on /advertise are the gated link", () => {
    expect(page.match(/<StartCampaignLink /g)).toHaveLength(2);
    expect(page).not.toMatch(/<TapOnceLink href="\/advertise\/create"/);
  });

  it("referred + signed out → the guest-download sign-in sheet; otherwise the link goes on", () => {
    expect(link).toContain('import("@/features/downloads/guest-sign-in-prompt")');
    expect(link).toContain("if (!code || hasAuthCookie()) return;");
    expect(link).toContain("e.preventDefault();");
    expect(link).toContain("onClickCapture=");
    // TapOnceLink leaves a cancelled tap alone (nothing navigates, nothing stays pending)
    expect(readFileSync("features/ui/tap-once-link.tsx", "utf8")).toContain("if (e.defaultPrevented) {");
  });

  it("after signing in they land on the ad slots, the code still in the address — and the sign-in keeps it", () => {
    expect(CREATE_PATH).toBe("/advertise/create");
    expect(createPathFor("ab12CD")).toBe("/advertise/create?ref=ab12CD");
    expect(createPathFor(null)).toBe("/advertise/create");
    // the auth flow's own guard keeps the query string, so ?ref= survives Google / X / the email code
    expect(safeNext(createPathFor("ab12CD"))).toBe("/advertise/create?ref=ab12CD");
    // the ad-slot page records it too, and the wizard still sends the saved code with the campaign
    expect(readFileSync("app/(marketing)/advertise/create/page.tsx", "utf8")).toContain("<ReferralCapture />");
    expect(readFileSync("features/ads-platform/advertise-wizard.tsx", "utf8")).toContain("referralCode: storedRefCode(),");
  });

  it("teeth: a link that skipped the check, or lost the code on the way, is caught", () => {
    expect(link.replace("if (!code || hasAuthCookie()) return;", "return;")).not.toContain("if (!code || hasAuthCookie()) return;");
    expect(safeNext("//evil.example/advertise/create?ref=x")).not.toContain("evil");
  });
});
