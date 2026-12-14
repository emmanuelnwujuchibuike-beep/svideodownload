import { afterEach, describe, expect, it } from "vitest";

import { downloadingNowHeld, holdDownloadingNow, releaseDownloadingNow } from "./downloading-now-hold";

// owner 2026-12-14: tapping "Create your ad" on the ad means the "People who recently saved" prompt never opens
describe("downloadingNowHeld", () => {
  afterEach(() => releaseDownloadingNow());

  it("nothing tapped, not creating an ad: the prompt may open", () => {
    expect(downloadingNowHeld(1_000, "/")).toBe(false);
  });
  it("a tap after the download completed holds back its prompt", () => {
    holdDownloadingNow(2_000);
    expect(downloadingNowHeld(1_000, "/")).toBe(true);
  });
  it("teeth: a tap BEFORE a later download does not silence that download's prompt", () => {
    holdDownloadingNow(500);
    expect(downloadingNowHeld(1_000, "/")).toBe(false);
  });
  it("taking the tap back releases it", () => {
    holdDownloadingNow(2_000);
    releaseDownloadingNow();
    expect(downloadingNowHeld(1_000, "/")).toBe(false);
  });
  it("while creating an ad (/advertise…) it never opens — but /advertiser-like paths are not that", () => {
    expect(downloadingNowHeld(1_000, "/advertise/create")).toBe(true);
    expect(downloadingNowHeld(1_000, "/advertise")).toBe(true);
    expect(downloadingNowHeld(1_000, "/advertisement-tips")).toBe(false);
  });
});
