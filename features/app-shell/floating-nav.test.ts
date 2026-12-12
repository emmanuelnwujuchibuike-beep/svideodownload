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
    // 2026-12-11 (owner, "BOTTOM NAV UPGRADE"): ONE floating capsule, centred, only as wide as its buttons — never edge to edge
    /\binset-x-0\b/.test(wrapper) &&
    /\bmx-auto\b/.test(wrapper) &&
    /\bw-max\b/.test(wrapper) &&
    !/\bw-full\b/.test(wrapper) &&
    // above the home indicator, by the shared gap
    /\bbottom-\[var\(--frenz-nav-gap\)\]/.test(wrapper) &&
    // the bar: 72 px (the shared height every page reserves), fully rounded, the design's skin (globals.css .fz-nav-bar)
    /"fz-nav-bar frenz-ui pointer-events-auto relative flex h-\[var\(--frenz-nav-height\)\][^"]*rounded-\[36px\]/.test(src) &&
    // ONE shared pill behind the active tab — Profile's too (owner 2026-12-12) — hidden on any other page
    /<span aria-hidden ref=\{pillRef\} className="fz-nav-pill" data-off=\{pillOff \|\| undefined\} \/>/.test(src) &&
    (src.match(/onGo=\{tap\}/g) ?? []).length >= 5 &&
    // Profile sits INSIDE the capsule, after the divider, as a tab like the others: the line glyph, the same active style
    /<span aria-hidden className="fz-nav-divider" \/>[\s\S]{0,800}<NavTab label="Me" href=\{profileHref\} icon=\{ProfileIcon\} activeIcon=\{ProfileIcon\} active=\{profileTabActive\}[^>]*\/>\s*<\/nav>/.test(src) &&
    // no opaque full-width slab left behind
    !/border-t border-border bg-background/.test(src) &&
    !/attract-loop|attract=/.test(src)
  );
}

describe("the floating glass bottom nav", () => {
  it("floats: one centred capsule only as wide as its buttons, above the safe area", () => {
    expect(floats(nav)).toBe(true);
  });

  it("teeth: a full-width bar, an opaque slab, a lost pill, Profile outside the bar or the pulse coming back fails", () => {
    expect(floats(nav.replace("mx-auto flex w-max", "mx-auto flex w-full"))).toBe(false);
    expect(floats(nav.split("onGo={tap}").join("onGo={go}"))).toBe(false);
    expect(floats(nav.replace("items-center gap-1 rounded-[36px]", "items-center gap-1 rounded-none"))).toBe(false);
    expect(floats(nav.replace('className="fz-nav-pill"', 'className="fz-nav-tile"'))).toBe(false);
    expect(floats(nav.replace("data-off={pillOff || undefined}", ""))).toBe(false);
    expect(floats(nav.replace('<span aria-hidden className="fz-nav-divider" />', ""))).toBe(false);
    expect(floats(nav.replace("fz-nav-bar frenz-ui pointer-events-auto", "border-t border-border bg-background pointer-events-auto"))).toBe(false);
    expect(floats(nav.replace("active={secondActive}", "attract={true}\n            active={secondActive}"))).toBe(false);
  });

  it("the design's skin, the spring pill, the sliding label and the press — and nothing runs at rest", () => {
    const bar = css.match(/\.fz-nav-bar \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(bar).toContain("background: rgb(255 255 255 / 0.88);");
    expect(bar).toContain("backdrop-filter: blur(22px);");
    expect(bar).toContain("border: 1px solid #e7e3f5;");
    expect(bar).not.toMatch(/transition|animation/);
    // a constrained device: no live blur; over a playing reel: no blur at all (dark, clear)
    expect(css).toMatch(/html\[data-glass="reduced"\] \.fz-nav-bar,\s*html\[data-glass="solid"\] \.fz-nav-bar \{\s*-webkit-backdrop-filter: none;/);
    expect(css).toMatch(/\.fz-nav-bar\.frenz-nav-glass--immersive \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/);
    // the pill: accent at 10 %, the CSS spring curve until nav-pill.ts takes over; no ring (Profile wears the pill since 2026-12-12)
    const pill = css.match(/\.fz-nav-pill \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(pill).toContain("background: rgb(91 63 214 / 0.1);");
    expect(pill).toContain("transform 0.45s cubic-bezier(0.3, 1.35, 0.5, 1)");
    expect(css).not.toMatch(/fz-nav-pill\[data-ring\]/);
    // only the active tab's label shows, sliding open; a tap scales to 0.9; reduced motion: no transitions
    expect(css).toMatch(/\.fz-nav-tab\[aria-current="page"\] \.fz-nav-label \{\s*max-width: 90px;/);
    expect(css).toMatch(/\.fz-nav-tab:active \{\s*transform: scale\(0\.9\);/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.fz-nav-pill,\s*\.fz-nav-tab,/);
    // the liquid spring: 260 / 22, the stretch from speed, reduced motion jumps, loaded only when the page is idle
    const spring = code("features/app-shell/nav-pill.ts");
    expect(spring).toContain("const STIFF = 260;");
    expect(spring).toContain("const DAMP = 22;");
    expect(spring).toContain("scale(${1 + speed * 0.12}, ${1 - speed * 0.04})");
    expect(spring).toMatch(/if \(reduce \|\| !placed\) return jump\(\);/);
    // the frame loop stops the frame it settles (nothing at rest)
    expect(spring).toMatch(/jump\(\);\s*raf = 0;\s*return;/);
    expect(nav).toContain('void import("@/features/app-shell/nav-pill")');
    expect(nav).toMatch(/requestIdleCallback/);
  });

  it("teeth: a spring that never stops, or a blur over the reel, is caught", () => {
    const spring = code("features/app-shell/nav-pill.ts");
    expect(/jump\(\);\s*raf = 0;\s*return;/.test(spring.replace(/jump\(\);\s*raf = 0;\s*return;/, "raf = requestAnimationFrame(step);"))).toBe(false);
    expect(/\.fz-nav-bar\.frenz-nav-glass--immersive \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/.test(css.replace(".fz-nav-bar.frenz-nav-glass--immersive {\n    -webkit-backdrop-filter: none;", ".fz-nav-bar.frenz-nav-glass--immersive {\n    -webkit-backdrop-filter: blur(22px);"))).toBe(false);
  });

  it("the shared glass tiers are unchanged", () => {
    const rule = css.match(/\.frenz-nav-glass \{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(rule).toMatch(/backdrop-filter: blur\(var\(--nav-glass-blur\)\)/);
    expect(rule).not.toMatch(/transition|animation/);
  });

  /*
    Owner, 2026-11-27: "Make the bottom NAV to be pure white and not liquid glass, and the text colour shouldn't have to
    change on background colour. And the bottom NAV should hide on scrolling down just like it does on as network
    global bottom ad slot."
  */
  it("solid white with fixed ink — the backdrop watcher no longer runs", () => {
    expect(nav).not.toContain("watchNavBackdrop");
    expect(nav).not.toMatch(/"liquid-glass liquid-glass-(bar|circle)/);
    // 2026-12-11 (owner's design): inactive #5F5E6B (#A19FAD in dark), active #5B3FD6 (#C4B5FF) — fixed ink, never re-read off the backdrop
    expect(code("features/app-shell/mobile-nav.tsx")).toContain('const GLYPH_INACTIVE = "nav-ink text-[#5F5E6B] dark:text-[#A19FAD]";');
    expect(code("features/app-shell/mobile-nav.tsx")).toContain('const GLYPH_ACTIVE = "text-[#5B3FD6] dark:text-[#C4B5FF]";');
  });
  it("hides on EVERY scroll down (not only when an ad bar is docked), and comes back on scroll up", () => {
    expect(nav).toContain('const hideForScroll = scrollDir === "down" || creationScreen;');
    // teeth: the old ad-bar-only condition is gone
    expect(nav).not.toContain("bottomAdBarPresent && scrollDir");
  });

  it("every surface reserves the same clearance the pill is built from", () => {
    expect(css).toMatch(/--frenz-nav-clearance: calc\(var\(--frenz-nav-height\) \+ var\(--frenz-nav-gap\)\);/);
    // low, just clear of the home indicator (owner 2026-12-12: "too upwards … sit bottom below as the former one")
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
    expect(css).toMatch(/--frenz-nav-height: 4\.5rem;/);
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
