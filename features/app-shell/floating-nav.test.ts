import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner, 2026-10-09: "a genuinely floating Instagram/WhatsApp-inspired glass
 * bottom navigation with visible left and right margins … The navigation MUST
 * NOT extend from the left edge to the right edge of the screen … Do not attach
 * a full-width opaque background behind it."
 */
const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
// Comments stripped: the file DOCUMENTS the bar and the pulse it replaced.
const nav = code("features/app-shell/mobile-nav.tsx")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");
const css = code("app/globals.css");

/** The floating-pill rules as a function of the nav's source, so the teeth can run them on a broken copy. */
function floats(src: string): boolean {
  // the wrapper may carry the frenz-mobile-nav-wrap hook first (globals.css: the nav steps aside while Reels is open)
  const wrapper = src.match(/"(?:frenz-mobile-nav-wrap )?pointer-events-none fixed [^"]*"/)?.[0] ?? "";
  return (
    // inset from both edges, centred, capped — never edge to edge
    /\binset-x-0\b/.test(wrapper) &&
    /\bmx-auto\b/.test(wrapper) &&
    // ~12 px from each side (liquid glass brief, 2026-11-01); 10 px under 380 px wide
    /\bmin-\[380px\]:w-\[calc\(100%-1\.5rem\)\]/.test(wrapper) &&
    /\bmax-w-\[560px\]/.test(wrapper) &&
    !/\bw-full\b/.test(wrapper) &&
    // above the home indicator, by the shared gap
    /\bbottom-\[var\(--frenz-nav-gap\)\]/.test(wrapper) &&
    // the bar: glass, fully round (design/frenz-exclusive-feed.html, owner 2026-10-31), a fixed height every page can reserve
    // 2026-11-01: the shared liquid glass (app/globals.css .liquid-glass, features/ui/liquid-glass.test.ts)
    // 2026-11-27 (owner): "pure white and not liquid glass" — solid white, the capsule shape kept
    /"frenz-nav-solid fz-soft-nav liquid-glass-bar frenz-ui pointer-events-auto relative flex h-\[var\(--frenz-nav-height\)\] min-w-0 flex-1[^"]*rounded-\[22px\] bg-white/.test(src) &&
    // a SEPARATE round CLEAR-GLASS button (Profile, 66 px) beside the bar — no purple gradient (owner, 2026-10-31) — and
    // ONE glass lens under the active tab
    // 58 px under 380 px wide so the four tabs keep their room (owner, 2026-11-01: "the bottom NAV feels a bit tight on
    // small screen"), 66 px from there up
    /"frenz-nav-solid fz-soft-nav liquid-glass-circle pointer-events-auto relative flex h-\[58px\] w-\[58px\][^"]*rounded-\[22px\] bg-white[^"]*min-\[380px\]:h-\[66px\] min-\[380px\]:w-\[66px\]/.test(src) &&
    !/#5B5BF0,#7B5CF0,#B86CF2/.test(src) &&
    // the lens springs on the shared liquid-glass curve and squishes once per tap (cleared when the keyframe ends)
    /<span aria-hidden ref=\{lensRef\} className="frenz-nav-lens liquid-glass-lens" data-off=\{lensAt < 0 \|\| undefined\} onAnimationEnd=/.test(src) &&
    (src.match(/onGo=\{tap\}/g) ?? []).length >= 4 &&
    /\["--i" as string\]: Math\.max\(lensAt, 0\)/.test(src) &&
    // the lens moves on the tap, not when the page arrives
    /const lensAt = pendingTab >= 0 \? pendingTab : routeActive\.indexOf\(true\);/.test(src) &&
    // no opaque full-width slab left behind
    !/border-t border-border bg-background/.test(src) &&
    // nothing loops on the bar
    !/attract-loop|attract=/.test(src)
  );
}

describe("the floating glass bottom nav", () => {
  it("floats: inset from both edges, centred, capped at 560px, above the safe area", () => {
    expect(floats(nav)).toBe(true);
  });

  it("teeth: a full-width bar, an opaque slab, or the pulse coming back fails", () => {
    expect(floats(nav.replace("min-[380px]:w-[calc(100%-1.5rem)]", "w-full"))).toBe(false);
    expect(floats(nav.split("onGo={tap}").join("onGo={go}"))).toBe(false);
    expect(floats(nav.replace("relative flex h-[var(--frenz-nav-height)] min-w-0 flex-1 items-center gap-0.5 rounded-[22px]", "relative flex h-[var(--frenz-nav-height)] min-w-0 flex-1 items-center gap-0.5 rounded-none"))).toBe(false);
    expect(floats(nav.replace("frenz-nav-solid fz-soft-nav liquid-glass-circle pointer-events-auto relative flex h-[58px] w-[58px]", "pointer-events-auto relative flex h-[58px] w-[58px]"))).toBe(false);
    expect(floats(nav.replace("self-center rounded-[22px]", "self-center rounded-[22px] bg-[linear-gradient(135deg,#5B5BF0,#7B5CF0,#B86CF2)]"))).toBe(false);
    expect(floats(nav.replace('className="frenz-nav-lens liquid-glass-lens"', 'className="frenz-nav-tile"'))).toBe(false);
    expect(floats(nav.replace('["--i" as string]: Math.max(lensAt, 0)', '["--i" as string]: 0'))).toBe(false);
    expect(floats(nav.replace("const lensAt = pendingTab >= 0 ? pendingTab : routeActive.indexOf(true);", "const lensAt = routeActive.indexOf(true);"))).toBe(false);
    expect(floats(nav.replace("frenz-nav-solid fz-soft-nav liquid-glass-bar frenz-ui pointer-events-auto", "border-t border-border bg-background pointer-events-auto"))).toBe(false);
    // teeth (2026-11-27): the glass coming back on the bar fails
    expect(floats(nav.replace("frenz-nav-solid fz-soft-nav liquid-glass-bar", "liquid-glass liquid-glass-bar"))).toBe(false);
    expect(floats(nav.replace("active={secondActive}", "attract={true}\n            active={secondActive}"))).toBe(false);
  });

  it("is real glass with the .ai-glass fallback tiers, and nothing on it transitions", () => {
    const rule = css.match(/\.frenz-nav-glass \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(rule).toMatch(/backdrop-filter: blur\(var\(--nav-glass-blur\)\)/);
    expect(rule).toMatch(/background-color: rgb\(var\(--nav-glass-rgb\) \/ var\(--nav-glass-fill\)\)/);
    expect(rule).not.toMatch(/transition|animation/);
    // reduced device / motion, no support, reduced transparency
    expect(css).toMatch(/html\[data-glass="reduced"\]\) \.frenz-nav-glass/);
    // Inside the SAME tier blocks as .ai-glass (one hierarchy, one source order).
    expect(css).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{\n {4}\.ai-glass \{[^}]*\}\n {4}\.frenz-nav-glass \{\n {6}--nav-glass-fill: 0\.99;/);
    // 2026-11-01 (owner, liquid glass brief): the shared liquid recipe — white .22 under 10 px blur (was 12: lighter on
    // the GPU) at 180 % with a slight lift, a 0.5 px white edge, specular edges from inset shadows only
    expect(rule).toMatch(/--nav-glass-rgb: 255 255 255;/);
    // 2026-11-03 (owner, iOS 27.2 reference): clearer — a 14 % tint under a LITTLE (4 px) blur, a brighter rim
    // 2026-11-05 (owner, iOS 27.2 Contacts reference: "not a white pill"): almost no fill — the edge draws the glass
    expect(rule).toMatch(/--nav-glass-fill: 0\.06;/);
    expect(rule).toMatch(/--nav-glass-blur: 4px;/);
    // 2026-11-04 (owner, ConvertEasy's tab bar as the iOS 27 reference): a milky top fading to clear (.14 + .28 ≈ .42)
    // a soft top-left light, not a white band; the glint rim is ::before and the border stays clear
    expect(rule).toContain("background-image: radial-gradient(130% 120% at 28% -12%, rgb(255 255 255 / 0.3), rgb(255 255 255 / 0) 55%);");
    expect(rule).toContain("border: 1px solid transparent;");
    expect(css).toContain(":is(.frenz-nav-glass, .liquid-glass)::before {");
    // the reduced tier is still glass (a light tint, 2 px blur), never the opaque white bar
    expect(css).toContain(':where(html[data-a11y-motion="reduce"], html[data-glass="reduced"]) .frenz-nav-glass {\n    --nav-glass-fill: 0.3;');
    expect(rule).toContain("saturate(180%) brightness(1.03);");
    // 2026-11-05: ONE fine hairline outside (never a doubled edge), the bright inner top line, the inner edge shade
    expect(rule).toContain("0 0 0 0.5px rgb(16 16 20 / 0.1),");
    expect(rule.match(/0 0 0 0.5px/g)).toHaveLength(1);
    expect(rule).toContain("inset 0 1px 1px rgb(255 255 255 / 0.85),");
    expect(rule).toContain("inset 0 0 10px 1px rgb(16 16 20 / 0.07),");
    // the lift sits UNDER the glass (negative spread), not a haze all round
    expect(rule).toContain("0 8px 24px -10px rgb(16 16 20 / 0.24);");
    // no extra light layers clouding the glass: the crystal border IS the rim
    expect(css).not.toMatch(/\.frenz-nav-glass::(?:before|after) \{/);
    expect(css).not.toMatch(/\.liquid-glass::after \{/); // the old full reflection ring
    // 2026-11-04 (owner, iOS 27.2): the one light layer is the shared top + bottom reflection, faded before the sides
    const spec = css.match(/:is\(\.liquid-glass, \.frenz-nav-glass[^)]*\)::after \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(spec).toMatch(/inset 0 2px 0 -0\.5px/);
    expect(spec).toMatch(/inset 0 -1\.5px 0 -0\.25px/);
    expect(spec).toMatch(/mask-image: linear-gradient\(90deg, transparent 4%/);
    // the lens springs between tabs in CSS and magnifies on press
    const lens = css.match(/\.frenz-nav-lens \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(lens).toMatch(/transform: translateX\(calc\(var\(--i, 0\) \* \(100% \+ 2px\)\)\);/);
    expect(lens).toMatch(/width: calc\(\(100% - 18px\) \/ 4\);/);
    // 2026-11-03 (owner, the "Liquid Glass Nav" reference): "use this press smooth and soft press swell animation …
    // especially for the bottom NAV clicks" — held, the lens swells to the reference's 1.3 × 1.38 on the same spring
    expect(css).toMatch(/\.frenz-nav-pressing \.frenz-nav-lens \{[^}]*scale\(1\.3, 1\.38\)/);
    expect(css).not.toMatch(/\.frenz-nav-pressing[^{]*\.liquid-glass-lens \{/);
    // a tap lifts the same capsule, keeps it lifted while it travels, then settles (one CSS keyframe — no JS loop)
    expect(css).toMatch(/@keyframes liquid-glass-squish \{\s*22%,\s*60% \{\s*scale: 1\.3 1\.38;\s*\}\s*to \{/);
    // the active tab is a softly pressed-in well, NOT the reference's near-white (owner) — no fill above a third white
    const rest = css.match(/\.frenz-nav-lens \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    const whites = [...rest.matchAll(/rgb\((?:2[2-5]\d) (?:2[2-5]\d) (?:2[2-5]\d) \/ (0\.\d+)\)/g)].map((m) => Number(m[1]));
    expect(Math.max(...whites.filter((_, i) => i < 3))).toBeLessThanOrEqual(0.34);
    // every glass button swells under the finger and springs back; reduced motion turns it off
    expect(css).toMatch(/:is\(a, button\):is\(\.liquid-glass, \.frenz-nav-glass, \.glass, \.glass-strong, \.ex-glass\):active \{[^}]*scale: 1\.06;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:is\(a, button\):is\([^)]*\),\s*\.liquid-glass-bar,/);
    // immersive (Reels) keeps its dark glass — no white light over video
    expect(css.match(/\.frenz-nav-glass\.frenz-nav-glass--immersive \{[\s\S]*?\}/)?.[0] ?? "").toMatch(/background-image: none;/);
    expect(rule).not.toMatch(/rgb\(16 24 40/);
    const darkRule = css.match(/\.dark \.frenz-nav-glass \{[\s\S]*?\}/)?.[0] ?? "";
    expect(darkRule).toMatch(/--nav-glass-rgb: 18 18 22;/);
    expect(darkRule).toMatch(/0 0 0 0\.5px rgb\(0 0 0 \/ 0\.6\),/);
    expect(darkRule).toMatch(/0 10px 28px -10px rgb\(0 0 0 \/ 0\.7\)/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\), \(prefers-contrast: more\) \{\n {4}\.ai-glass \{[^}]*\}\n {4}\.frenz-nav-glass \{\n {6}--nav-glass-fill: 1;/);
    // the base rule comes BEFORE every tier, so the tiers win by source order
    expect(css.indexOf(".frenz-nav-glass {")).toBeLessThan(css.indexOf('html[data-glass="reduced"]) .frenz-nav-glass'));
    // the dark theme must not set the fill, or it would out-rank the tiers
    const dark = css.match(/\.dark \.frenz-nav-glass \{[\s\S]*?\}/)?.[0] ?? "";
    expect(dark).not.toMatch(/--nav-glass-fill/);
  });

  /*
    Owner, 2026-11-27: "Make the bottom NAV to be pure white and not liquid glass, and the text colour shouldn't have to
    change on background colour. And the bottom NAV should hide on scrolling down just like it does on as network
    global bottom ad slot."
  */
  it("solid white with fixed ink — the backdrop watcher no longer runs", () => {
    expect(nav).not.toContain("watchNavBackdrop");
    expect(nav).not.toMatch(/"liquid-glass liquid-glass-(bar|circle)/);
    expect(code("features/app-shell/mobile-nav.tsx")).toContain('const GLYPH_INACTIVE = "nav-ink text-frenz-ink/80";');
  });
  it("hides on EVERY scroll down (not only when an ad bar is docked), and comes back on scroll up", () => {
    expect(nav).toContain('const hideForScroll = scrollDir === "down" || creationScreen;');
    // teeth: the old ad-bar-only condition is gone
    expect(nav).not.toContain("bottomAdBarPresent && scrollDir");
  });

  it("every surface reserves the same clearance the pill is built from", () => {
    expect(css).toMatch(/--frenz-nav-clearance: calc\(var\(--frenz-nav-height\) \+ var\(--frenz-nav-gap\)\);/);
    // low, but clear of the home indicator (owner: "it shouldn't float much too high")
    expect(css).toMatch(/--frenz-nav-gap: max\(0\.5rem, calc\(env\(safe-area-inset-bottom\) - 0\.75rem\)\);/);
    expect(code("features/app-shell/app-content.tsx")).toContain("pb-[calc(var(--frenz-nav-clearance)+1.5rem)]");
    expect(code("app/(app)/messages/layout.tsx")).toContain("h-[calc(100dvh-var(--frenz-nav-clearance))]");
    // the nav is on every marketing page again, for every visitor (owner, 2026-10-30), so its spacer is back in the layout
    expect(code("app/(marketing)/layout.tsx")).toContain("h-[calc(var(--frenz-nav-clearance)+0.75rem)] lg:hidden");
    expect(code("components/landing/mobile-app-nav.tsx")).toContain("return <MobileNav marketing />;");
  });

  /*
    Owner, 2026-11-03 (screenshot): on the Exclusive dashboard the nav covered "Remove payout account", the page's last
    row. That page renders without AppContent, so its own root must reserve the clearance.
  */
  it("the Exclusive dashboard (no AppContent) reserves the clearance on its own root", () => {
    expect(code("app/(app)/exclusive/dashboard/page.tsx")).not.toContain("AppContent");
    expect(reservesNavClearance(rootClass(code("features/sub/subs-dashboard.tsx"), "frenz-ui mx-auto"))).toBe(true);
  });

  it("teeth: a root with only a fixed bottom padding fails", () => {
    expect(reservesNavClearance("frenz-ui mx-auto w-full max-w-2xl px-4 pb-10 pt-2 text-frenz-ink")).toBe(false);
    expect(reservesNavClearance("frenz-ui mx-auto pb-[calc(var(--frenz-nav-clearance,5rem)+1.5rem)] lg:pb-10")).toBe(true);
  });

  it("on Reels the nav steps aside and the scrubber sits above the COMMENT BAR (owner, 2026-11-05)", () => {
    const reel = code("features/feed/reel-viewer.tsx");
    // the comment bar is 3.5 rem + the inset; the scrubber sits just above it, the picture ends at it
    expect(reel).toContain('"!bottom-[calc(3.85rem+env(safe-area-inset-bottom))] lg:!bottom-4"');
    expect(reel).toContain("bottom-[calc(env(safe-area-inset-bottom)+3.5rem)] top-[var(--frenz-safe-top)] lg:bottom-0 lg:top-0");
    expect(reel).toContain("<ViewerCommentBar");
    expect(code("features/app-shell/mobile-nav.tsx")).toContain("const creationScreen = AI_CREATION_SCREEN.test(pathname) || immersive;");
    expect(css).toMatch(/--frenz-nav-height: 4\.25rem;/);
  });
});

describe("Support lives in the profile menu for members (owner, 2026-10-09)", () => {
  /*
    2026-10-18 (owner, Menu.dc.html): Support is "Help & support" in the menu's "More" list, and the
    footer is the Light / Dark / Auto switch and sign out. Still in the profile menu for members.
  */
  function supportInMore(src: string): boolean {
    return /const MORE[^=]*= \[[\s\S]*?\{ label: "Help & support", href: "\/support"/.test(src) && /\{\/\* Footer — Light \/ Dark \/ Auto and sign out \*\/\}[\s\S]{0,200}<ThemeToggle variant="segmented"/.test(src);
  }
  const menu = code("features/profile/profile-menu-panel.tsx");
  it("the menu carries Help & support in More, and the footer the theme switch", () => {
    expect(supportInMore(menu)).toBe(true);
  });
  it("teeth: Support missing from the menu fails", () => {
    expect(supportInMore(menu.replace('href: "/support"', 'href: "/help"'))).toBe(false);
  });
  // 2026-10-16 (owner): Support → Chats on the landing too; a guest gets an empty inbox and a sign-in modal
  const chatsForAll = (src: string) =>
    /\n\s*<NavTab label="Chats" href="\/messages"[^\n]*badge=\{handle \? unread : 0\}/.test(src) && !src.includes('<NavTab label="Support"');
  it("everyone's bottom nav has Chats; no Support tab", () => {
    expect(chatsForAll(nav)).toBe(true);
  });
  it("teeth: a Support tab back on the bar fails", () => {
    expect(chatsForAll(nav + '\n<NavTab label="Support" href="/support" />')).toBe(false);
  });
  it("a guest's chat page: no fetch, no avatar, no stories; actions ask to sign in", () => {
    const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    expect(read("features/social/instant-inbox.tsx")).toContain("return useIsGuest() ? <GuestInbox /> : <MemberInbox variant={variant} />;");
    expect(read("features/social/inbox-header-actions.tsx")).toContain("return guest ? <GuestHeaderActions /> : <MemberHeaderActions />;");
    expect(read("features/social/inbox-mobile-chrome.tsx")).toContain("{guest ? null : <InboxStoriesRow />}");
    const guestActions = read("features/social/inbox-header-actions.tsx").split("function GuestHeaderActions")[1]!.split("function MemberHeaderActions")[0]!;
    expect(guestActions).not.toContain("<UserMenu");
    expect(guestActions).toContain("<GuestSignInModal");
  });
});

/** the className of the first element whose class starts with `prefix` */
function rootClass(src: string, prefix: string): string {
  const m = src.match(new RegExp(`className="(${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^"]*)"`));
  return m?.[1] ?? "";
}

/** a mobile bottom padding built from the nav's own clearance (not a fixed size) */
function reservesNavClearance(cls: string): boolean {
  return /(^|\s)pb-\[calc\(var\(--frenz-nav-clearance[^)]*\)\+[\d.]+rem\)\]/.test(cls);
}
