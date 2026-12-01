import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { WARM_WIDTHS, warmUrls } from "@/lib/wallpapers-warm";

const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// Owner list, 2026-10-09 (before Part 10).

describe("landing speed test (LCP 4.3 s, TTI 9.2 s)", () => {
  it("the rotator requests nothing extra until the page has loaded, and never ticks before its next frame exists", () => {
    const r = code("components/wallpapers/wallpaper-cta-rotator.tsx");
    expect(r).not.toContain("setTimeout(() => setRevealed(true), 50)");
    expect(r).toContain('window.addEventListener("load", whenIdle, { once: true });');
    expect(r).toContain("requestIdleCallback(start");
    expect(r).toContain("const run = started && onScreen && !document.hidden;");
    // Part 9's three-frame window stays: only the frames around the active one are mounted
    expect(r).toContain("if (!keep(i)) return null;");
    expect(r).toContain("priority={i === 0}");
  });

  it("a published wallpaper warms the exact variants the landing card asks for", () => {
    const urls = warmUrls("https://x.supabase.co/storage/v1/object/public/wallpapers/a b.jpg", "https://frenzsave.com");
    expect(urls).toHaveLength(WARM_WIDTHS.length);
    // byte-identical to next/image's own URL: encoded src, a configured deviceSize, the card's quality
    expect(urls[0]).toBe("https://frenzsave.com/_next/image?url=https%3A%2F%2Fx.supabase.co%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fwallpapers%2Fa%20b.jpg&w=640&q=50");
    const cfg = code("next.config.ts");
    for (const w of WARM_WIDTHS) expect(cfg).toMatch(new RegExp(`deviceSizes: \\[[^\\]]*\\b${w}\\b`));
    for (const f of ["app/api/wallpapers/share/route.ts", "app/api/admin/wallpapers/route.ts"]) {
      expect(code(f), f).toContain("if (warm.length) after(() => Promise.all(warm.map(warmWallpaperImage)));");
    }
  });

  it("a browser tab never preloads the installed-app splash", () => {
    expect(code("app/layout.tsx")).toContain('href="/brand/wordmark.png" fetchPriority="high" media="(display-mode: standalone)"');
    // the boot logo is a background that applies ONLY under html.frenz-boot-on (installed app + boot route) — never an
    // <img> a browser tab would fetch (2026-10-29: it now paints with the first frame)
    const boot = code("features/app-shell/boot-splash.tsx");
    expect(boot).toContain("html.frenz-boot-on .frenz-boot__wm{background:url(${WORDMARK_SRC})");
    expect(boot).not.toMatch(/<img[^>]+(frenz-logo-splash|wordmark)/);
  });
});

describe("credits page and AI dashboard strip: no reload on entry", () => {
  it("one shared wallet, no mount fetch, one realtime channel", () => {
    const w = code("features/ai/wallet/use-wallet.ts");
    expect(w).toContain("revalidateOnMount: false");
    expect(w).toContain("revalidateOnFocus: false");
    expect(w).toContain("stop ??= startChannel(uid);");
    expect(w).not.toMatch(/setInterval|refetchInterval/);
  });

  it("the credits page reads it and only re-reads after a payment return", () => {
    const p = code("features/ai/frenz-ai-usage-page.tsx");
    expect(p).toContain("const wallet = useWallet();");
    expect(p).toContain("if (planReturn || reference || welcome) await load();");
    expect(p).not.toContain(".channel(`wallet-balance:");
  });

  it("the strip paints from the snapshot on client navigations, never an empty first frame", () => {
    const s = code("features/ai/design/ai-credit-strip.tsx");
    expect(s).toContain("let stripHydrated = false;");
    expect(s).toContain("stripHydrated && hasAuthCookie() ? readCachedCharacterReplaceBalance() : null");
    expect(s).toContain("    stripHydrated = true;");
    // live, without polling: the snapshot write announces itself
    expect(s).toContain("window.addEventListener(BALANCE_EVENT, onBalance);");
  });
});

describe("small fixes", () => {
  it("the credit strip logo has no black tile", () => {
    const s = code("features/ai/design/ai-credit-strip.tsx");
    expect(s).toContain('<span className="flex h-8 w-8 shrink-0 items-center justify-center">');
    expect(s).not.toMatch(/bg-black/);
  });

  it("the plan badge has no square ring", () => {
    expect(code("features/auth/user-menu.tsx")).toContain('<MyDiamondCrownBadge size="xs" className="absolute -bottom-1 -right-1" />');
    expect(code("app/(app)/account/page.tsx")).not.toMatch(/DiamondCrownBadge[^\n]*ring-2/);
  });

  it("My ads (was Promote) responds on the first tap with a spinner and warms its route", () => {
    // 2026-12-01: the pill became a cube (hero-tiles.tsx) — no spinner inside it; on the first tap the whole cell shrinks
    const b = code("features/downloads/promote-button.tsx");
    expect(b).toContain("warmOnIdle");
    expect(b).toContain("CUBE_CELL");
    expect(code("features/downloads/hero-tiles.tsx")).toContain("data-[pending]:scale-[0.96]");
  });

  it("the ad button is beside More from Frenz Studio, not in the top bar (owner 2026-11-29; it was in the bar since 2026-10-15)", () => {
    expect(code("features/app-shell/app-topbar.tsx")).not.toContain("<PromoteButton");
    const core = code("features/downloads/download-page-core.tsx");
    expect(core).toContain('<PromoteButton discount={adDiscount} />');
    // no credits strip above the landing's hero either (2026-10-18: one layout, the redesign)
    expect(core).not.toContain("<AiCreditStrip");
    // the redesigned /downloads (2026-10-18) renders no credits strip at all
    expect(code("features/downloads/downloads-page.tsx")).not.toMatch(/AiCreditStrip|topCredits="strip"/);
  });

  it("Save. Discover. Create and earn. is the landing's H1, with its description (owner 2026-10-18)", () => {
    const core = code("features/downloads/download-page-core.tsx");
    const hero = code("features/downloads/home-screen.tsx");
    // the hero comes first, before the paste card
    expect(core.indexOf("<HomeHero />")).toBeGreaterThan(-1);
    expect(core.indexOf("<HomeHero />")).toBeLessThan(core.indexOf("<DownloadBox"));
    // (2026-11-28: the h1 also carries fz-hero-h1 / fz-hero-b, the hero's colours; the robot's turn shows an
    // aria-hidden copy of the same words beside it, features/downloads/hero-fx.tsx)
    expect(hero).toMatch(/<h1 className="(?:fz-hero-h1 )?(?:fz-hero-b )?font-display[^"]*">[\s\S]*?Save\. <span[^>]*>Discover\.<\/span>[\s\S]*?Create and earn\./);
    expect(hero).toContain("one super app.");
  });
});

describe("admin pushes for referrals", () => {
  it("a referral sign-in pushes after the claim succeeds", () => {
    const r = code("app/api/referrals/claim/route.ts");
    expect(r).toContain("if (out.ok) after(() => notifyAdminsOfReferralSignIn(user.id, out.referrerId ?? null));");
    expect(code("lib/referrals/server.ts")).toContain("referrerId: out.referrer_id ?? null");
  });

  it("copying or sharing the invite link pushes, signed-in and rate-capped", () => {
    const r = code("app/api/referrals/shared/route.ts");
    expect(r).toContain("if (!user) return");
    expect(r).toContain("shareLimiter.limit(`referral-alert:${user.id}`)");
    expect(r).toContain("after(() => notifyAdminsOfReferralShare(user.id");
    for (const f of ["features/rewards/rewards-page.tsx", "features/rewards/referral-banner.tsx"]) {
      expect(code(f), f).toContain('if (out === "copied" || out === "shared") reportReferralShared(out,');
    }
  });
});

// owner, 2026-10-09: "History Medias and the Frenz logo at the top reloads on every page entry"
describe("no flash on page entry", () => {
  it("history tiles load section by section — only the FIRST SCREENFUL is eager; a seen one decodes sync", () => {
    const t = code("components/ui/smart-thumb.tsx");
    // owner, later the same day: "the medias shouldn't load at once … section by section"
    // 2026-10-12 ("shows grey for a while on every entry"): the first rows only may skip the lazy wait —
    // eager is opt-in per tile, lazy stays the default, and the gallery bounds it to cols × 5 tiles
    expect(t).toContain('loading={eager ? "eager" : "lazy"}');
    expect(t).toContain("eager = false");
    expect(t).toContain('decoding={isImageSeen(src) ? "sync" : "async"}');
    // 2026-10-14: the handler also hands the src to History's keeper (features/history/thumb-keep.ts)
    expect(t).toMatch(/onLoad=\{\(e\) => \{\s*markImageSeen\(src, e\.currentTarget\);/);
    const g = code("features/history/media-gallery.tsx");
    expect(g).toContain("sorted.slice(0, effCols * 5)");
    expect(g).toContain("eager={i < effCols * 5}");
    // never "everything eager": no tile is eager without the bound
    expect(g).not.toMatch(/eager=\{true\}|<(GalleryTile|SmartThumb)\b[^>]*\seager[\s/>]/);
  });

  it("the Frenz logo is eager and decoded synchronously", () => {
    const l = code("components/brand/frenz-logo.tsx");
    expect(l).toContain('loading={priority ? undefined : "eager"}');
    expect(l).toContain('decoding="sync"');
  });
});
