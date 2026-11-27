import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-27 (on a screenshot of the paste box): "I said the background, not the button. The buttons and
// placeholder should be reverted. Only the background should be the gradient."
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const CARDS = ["features/downloads/downloads-page.tsx", "features/downloads/download-page-core.tsx", "app/(marketing)/[downloader]/page.tsx"];
const cardHasGradient = (src: string) => /<Card as="section" raised [^>]*aria-label="Download a link" className="fz-soft /.test(src);

describe("the download box: the gradient is the card's background only", () => {
  it("every paste-box card is the soft gradient (teeth: without the class it fails)", () => {
    for (const f of CARDS) {
      const src = read(f);
      expect(cardHasGradient(src), f).toBe(true);
      expect(cardHasGradient(src.replace('className="fz-soft ', 'className="'))).toBe(false);
    }
  });

  it("the paste field, the Download button and the platform line inside are back to how they were", () => {
    const box = read("features/downloads/download-box.tsx");
    expect(box).not.toContain("fz-soft");
    expect(box).toContain('<div className="flex h-[54px] items-center gap-2.5 rounded-2xl bg-frenz-fill pl-3.5 pr-1.5');
    expect(box).toContain('className="flex h-[54px] items-center justify-center gap-2.5 rounded-2xl bg-frenz-ink text-frenz-page');
    expect(box).toContain('<p className="mt-3 px-0.5 text-[13px] text-frenz-muted">');
  });
});
