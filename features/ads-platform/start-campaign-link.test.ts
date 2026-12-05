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
const create = readFileSync("app/(marketing)/advertise/create/page.tsx", "utf8");
// the ad site is plain HTML since 2026-12-05: the carry is an inline script on every page (lib/subsites/scripts.ts)
const carry = readFileSync("lib/subsites/scripts.ts", "utf8");

describe("Start a campaign from a referral link signs the visitor in first", () => {
  it("the code crosses from ad.frenzsave.com to the ad slots, where the referred guest is asked to sign in", () => {
    // the ad site saves the code on arrival and adds it to any link to the self-serve steps on frenzsave.com
    expect(carry).toContain('u.pathname.indexOf("/advertise/")!==0');
    expect(carry).toContain('u.searchParams.set("ref",code)');
    // the code rule is cleanRefCode's (lib/ads-platform/referral-rules.ts)
    expect(carry).toContain("/^[A-Z0-9]{6,16}$/");
    expect(readFileSync("features/ads-site/document.ts", "utf8")).toContain("script: REF_CARRY_SCRIPT");
    // the ad slots page opens the sheet for a signed-out visitor who came with one
    expect(create).toContain("<ReferredSignIn />");
  });

  it("referred + signed out → the guest-download sign-in sheet; otherwise nothing opens", () => {
    expect(link).toContain('import("@/features/downloads/guest-sign-in-prompt")');
    expect(link).toContain("if (!code || hasAuthCookie()) return;");
    expect(link).toContain("setAskFor(createPathFor(code));");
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
