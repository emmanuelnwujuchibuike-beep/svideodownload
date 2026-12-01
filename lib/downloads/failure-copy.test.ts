import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { DOWNLOAD_502_MESSAGE, DOWNLOAD_FAILED_MESSAGE, failureCopyFor, LINK_NOT_SERVABLE_MESSAGE } from "./failure-copy";

/* Owner 2026-12-01: a Pro or Business member is never told to "upgrade to Pro" when a link fails. */
const PRO_LINE = /upgrade to pro/i;

describe("failureCopyFor — the Pro line only for a visitor known to be free", () => {
  it("a free (or signed-out) visitor keeps the exact owner sentences", () => {
    for (const m of [LINK_NOT_SERVABLE_MESSAGE, DOWNLOAD_502_MESSAGE, DOWNLOAD_FAILED_MESSAGE]) expect(failureCopyFor(m, true)).toBe(m);
  });
  it("🔴 a paying member (or one whose plan has not loaded) never sees the upgrade line", () => {
    expect(failureCopyFor(LINK_NOT_SERVABLE_MESSAGE, false)).toBe("Oops — looks like your link can't be served at the moment. Please try again later.");
    expect(failureCopyFor(DOWNLOAD_502_MESSAGE, false)).toBe("Error 502: download failed. Please try again.");
    expect(failureCopyFor(DOWNLOAD_FAILED_MESSAGE, false)).toBe("Download failed. Please try again.");
  });
  it("another server's copy of the line (the worker) is stripped too; other errors pass through untouched", () => {
    const worker = "Oops — looks like your link can't be served at the moment. Try again later, or upgrade to Pro to download all restricted videos";
    expect(failureCopyFor(worker, false)).toBe("Oops — looks like your link can't be served at the moment. Try again later.");
    expect(failureCopyFor("Something odd. Upgrade to Pro to download all restricted videos.", false)).toBe("Something odd.");
    expect(failureCopyFor("Network error. Please check your connection.", false)).toBe("Network error. Please check your connection.");
    for (const m of [LINK_NOT_SERVABLE_MESSAGE, DOWNLOAD_502_MESSAGE, DOWNLOAD_FAILED_MESSAGE, worker]) expect(failureCopyFor(m, false)).not.toMatch(PRO_LINE);
  });
});

describe("every place a download failure is shown goes through it", () => {
  const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  it("the landing download box and the downloader card pass the plan (free AND loaded) — never the raw error", () => {
    for (const f of ["features/downloads/download-box.tsx", "features/downloader/downloader.tsx"]) {
      const s = src(f);
      expect(s, f).toContain('failureCopyFor(error, planReady && plan === "free")');
      expect(s, f).not.toMatch(/validationError \?\? error[}\s?]/);
    }
  });
  it("the download manager: every failure message and the retry toast; Go Pro only with the pitch", () => {
    const s = src("features/downloads/manager.ts");
    expect(s).toContain("return failureCopyFor(await rawFailureMessage(res), pitchUpgrade());");
    expect(s).toContain("toast(failureCopyFor(DOWNLOAD_FAILED_MESSAGE, pitch)");
    expect(s).toMatch(/\.\.\.\(pitch \? \{ action: \{ label: "Go Pro"/);
    expect(s).not.toMatch(/toast\(DOWNLOAD_FAILED_MESSAGE/);
  });
});
