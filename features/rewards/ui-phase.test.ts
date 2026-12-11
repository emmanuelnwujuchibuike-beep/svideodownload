import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner brief 2026-10-07 (UI/UX phase): AI Reels, the AI result's share and
 * reward feedback, the two credit classes, referrals, one share helper, and
 * the member's choice of payment provider. Pinned where a regression would
 * promise something the server did not grant, or open a second system.
 */
const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("AI Reels is a tab of the existing Reels deck, not a second product", () => {
  it("the tab exists and asks the same endpoint with the AI filter", () => {
    expect(code("features/reels/viewer/reel-tabs.tsx")).toContain('{ id: "ai", label: "AI Reels" }');
    const feed = code("features/reels/reels-feed.tsx");
    expect(feed).toContain('available={["for_you", "following", "ai"]}');
    expect(feed).toContain('...(sort === "ai" ? { content: "ai" } : {}),');
    expect(code("app/api/reels/route.ts")).toContain('contentType: sp.get("content") === "ai" ? "ai_video" : undefined');
  });
  it("the AI tab is never fetched AT mount — warmed a few seconds later so its tap is instant (owner 2026-10-31)", () => {
    // was: never fetched until opened. Superseded by the owner's "the top nav in reels loads full loads while navigating,
    // they should load like the bottom nav" — an AI tab fetched on tap blanked the deck behind a loader.
    const feed = code("features/reels/reels-feed.tsx");
    const at = feed.indexOf('fetchPage("ai", 0)');
    expect(at).toBeGreaterThan(-1);
    // inside a delayed timer, never in the mount's first request alongside the first reel
    const before = feed.slice(Math.max(0, at - 400), at);
    expect(before).toContain("const t = window.setTimeout(() => {\n      if (cacheRef.current!.ai) return;\n      ");
    expect(feed).toContain("    }, 4000);");
    // teeth: a fetch of the AI tab straight in the mount (no timer) is caught by the timer check above
    expect(feed.slice(feed.indexOf('fetchPage("following", 0)') - 200, feed.indexOf('fetchPage("following", 0)'))).not.toContain('fetchPage("ai"');
  });
  it("an empty AI Reels tab has its own premium empty state with one CTA", () => {
    const feed = code("features/reels/reels-feed.tsx");
    expect(feed).toContain("AI Reels are just getting started.");
    expect(feed).toContain("Create AI Video");
  });
  it("only an AI post carries the marker, and the reel says 'AI Generated' only for it", () => {
    const hf = code("lib/social/home-feed.ts");
    expect(hf).toContain('return v === "ai_video" || v === "ai_audio" ? { contentType: v } : {};');
    const rv = code("features/feed/reel-viewer.tsx");
    const at = rv.indexOf("AI Generated");
    expect(at).toBeGreaterThan(-1);
    expect(rv.slice(Math.max(0, at - 600), at)).toContain('item.contentType === "ai_video" ? (');
  });
});

describe("🔴 a reward is shown only after the server granted it", () => {
  it("the result card's numbers come from granted reward rows, never the rule", () => {
    const r = code("app/api/ai/jobs/[id]/rewards/route.ts");
    expect(r).toContain('.from("reward_events")');
    expect(r).toContain("generation: generation ? { credits: generation.amount } : null");
    // the share offer: rule on, long enough by the SERVER's measured duration, not yet rewarded
    expect(r).toContain("duration >= minSeconds - 0.05");
    expect(r).toContain("shareOffer: eligible && !share ?");
  });
  it("the card shows +N after publishing only from the publish response's granted reward", () => {
    const c = code("features/ai/video/ai-result-share.tsx");
    expect(c).toContain("json.reward ? `Shared to AI Reels · +${json.reward.credits} AI Credits` : \"Shared to AI Reels\"");
    expect(c).toContain("{status.shareOffer ? (");
    expect(c).not.toMatch(/\+3 AI Credits|\+5 AI Credits/);
  });
});

describe("two credit classes, said plainly", () => {
  const page = code("features/rewards/rewards-page.tsx");
  // owner, 2026-10-30: "remove the AI token, so only AI credit is there" — cashing out is for approved affiliates only
  it("one AI credits figure for everyone; an approved affiliate also sees Withdrawable — never Tokens", () => {
    expect(page).toContain('label="AI credits" value={wallet.balanceCredits}');
    expect(page).toContain('label="Withdrawable" value={wallet.withdrawableCredits}');
    expect(page).not.toContain('label="Tokens"');
  });
  it("a member who is not an affiliate is shown the affiliate program (through support), never the withdraw form", () => {
    expect(page).toContain("{aff.approved ? <WithdrawSection summary={summary} /> : <AffiliateSection summary={summary} />}");
    expect(page).toContain("Contact support to join");
  });
  it("withdrawing is offered only to an unrestricted affiliate with enough withdrawable credits", () => {
    expect(page).toContain("const canWithdraw = !q.restricted && !!w && wallet.withdrawableCredits >= w.minCredits;");
  });
});

describe("one share link for every surface", () => {
  it("the share sheet uses the member's attribution link only for their OWN post", () => {
    const s = code("features/social/share-sheet.tsx");
    expect(s).toContain("if (!open || !isOwner) return;");
    expect(s).toContain("const postUrl = () => ownLink ?? `${window.location.origin}/p/${postId}`;");
    expect(code("lib/referrals/share-client.ts")).toContain('fetch("/api/share-links"');
  });
});

describe("every paid button opens the region page (owner 2026-12-11): Africa → Korapay, the rest of the world → crypto from the wallet", () => {
  it("the old \"Pay with Paystack / Flutterwave\" picker is gone — only the options read is left", () => {
    const picker = code("features/ai/wallet/payment-provider-picker.tsx");
    expect(picker).not.toContain("export function PaymentProviderPicker");
    expect(picker).toContain("export function usePaymentOptions");
  });
  it("each paid surface opens the region page AND draws it (a hook that is opened but never rendered shows nothing)", () => {
    const surfaces = [
      "features/ai/wallet/recharge-sheet.tsx",
      "features/ai/frenz-ai-dashboard.tsx",
      "features/ai/credits/ai-plans-sheet.tsx",
      "features/monetization/upgrade-button.tsx",
      "features/monetization/upgrade-start.tsx",
      "features/sub/subscribe-card.tsx",
      "features/members/membership-page.tsx",
      "features/sub/subscriptions-manager.tsx",
      "features/account/paid-verification-card.tsx",
      "features/account/verification-flow.tsx",
      "features/ads-platform/advertise-wizard.tsx",
      "features/ads-platform/dashboard/campaign-detail.tsx",
    ];
    for (const f of surfaces) {
      const src = code(f);
      expect(src, f).toContain("usePaymentRegion()");
      expect(src, f).toContain("region.open(");
      expect(src, f).toContain("{region.gate}");
    }
    // the Exclusive hook hands its page to the card that renders it
    expect(code("features/sub/subscribe-checkout.tsx")).toContain("sheet: region.gate");
  });
  it("every Korapay checkout route checks the pick on the SERVER (device time zone, then IP) — never the page's word alone", () => {
    for (const f of ["app/api/ai/balance/topup/route.ts", "app/api/ai/character-replace/topup/route.ts", "app/api/ai/subscriptions/checkout/route.ts", "app/api/checkout/route.ts", "app/api/coin/deposits/route.ts", "app/api/sub/checkout/route.ts", "app/api/verification/paid/route.ts", "app/api/ads/payment/create/route.ts"]) {
      expect(code(f), f).toContain("africaCheckout(");
    }
  });
  it("the region page is loaded by a plain import() on the first tap — never next/dynamic, never on first paint", () => {
    const hook = code("features/payments/use-payment-region.tsx");
    expect(hook).toContain('import("./region-gate")');
    expect(hook).not.toMatch(/from "next\/dynamic"|import\(\s*"next\/dynamic"/);
  });
});
