import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CARD_MAX, CARD_WIDE_MAX, cardMediaBox } from "@/lib/ads-platform/media-spec";

/* Owner, 2026-11-27: "expand the width of self ad slot on the landing and Download page." */
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("the self-ad card is wide on the landing and download pages", () => {
  it("a landscape creative gets the full 600 px there, 320 elsewhere — same ratio, never cropped", () => {
    expect(cardMediaBox(1200, 628, CARD_WIDE_MAX)).toEqual({ width: 600, height: 314 });
    expect(cardMediaBox(1200, 628)).toEqual({ width: CARD_MAX.width, height: 167 });
  });
  it("every landing and download slot asks for it; the card and its media both follow", () => {
    const landing = src("app/(marketing)/page.tsx");
    expect(landing).toContain('<LazyAdSurface zone="landing_section_break" fullBleed wideSelfAd />');
    expect(landing).toContain('<AdSurface zone="homepage_top" maxWidth="max-w-3xl" wideSelfAd />');
    const core = src("features/downloads/download-page-core.tsx");
    expect(core).toContain('<LazyAdSurface zone="landing_under_wallpaper" wideSelfAd />');
    expect(core).toContain('<LazyAdSurface zone="under_download" fullBleed wideSelfAd className="mt-6" />');
    // the signed-in Download page (/downloads) too — its own component, missed the first time (owner, 2026-11-27)
    const downloads = src("features/downloads/downloads-page.tsx");
    expect(downloads).toContain('<LazyAdSurface zone="under_download" fullBleed wideSelfAd className="mt-6" />');
    expect(downloads).toContain('<DownloadHistoryAd position="top" maxWidth="max-w-3xl" wideSelfAd />');
    expect(downloads).toContain('<DownloadHistoryAd position="bottom" maxWidth="max-w-3xl" wideSelfAd />');
    expect(src("features/monetization/download-history-ad.tsx")).toContain("wideSelfAd={wideSelfAd}");
    expect(src("features/monetization/lazy-ad-surface.tsx")).toContain("wideSelfAd={wideSelfAd}");
    expect(src("features/monetization/ad-surface.tsx")).toContain("wide={wideSelfAd}");
    expect(src("features/ads-platform/serve/self-ad-card.tsx")).toContain('wide ? "mx-auto w-full max-w-[600px]"');
    expect(src("features/ads-platform/serve/self-ad-banner.tsx")).toContain("cardMediaBox(current.w, current.h, wide ? CARD_WIDE_MAX : undefined)");
  });
  it("teeth: other surfaces keep the 320 px card", () => {
    expect(src("features/ads-platform/serve/self-ad-card.tsx")).toContain('"mx-auto w-full max-w-[320px]"');
  });
});
