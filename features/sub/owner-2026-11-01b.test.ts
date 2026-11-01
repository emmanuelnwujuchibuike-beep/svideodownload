import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-01 (second list): the Feed header's buttons gone after Reels; an empty chat without its top row;
  "playing your own exclusive video doesn't play, it shows like corrupted"; "uploading exclusive videos takes too long".
*/
const read = (p: string) => readFileSync(p, "utf8");

describe("an empty inbox keeps its search and filter row", () => {
  const list = read("features/social/conversation-list.tsx");
  it("no early return replaces the inbox; the message is the All tab's empty state", () => {
    const ok = (src: string) => !/if \(empty\) \{\s*return \(/.test(src) && /: empty\s*\? "No conversations yet\. Open someone/.test(src);
    expect(ok(list)).toBe(true);
    // teeth: the early return that shipped
    expect(ok(list.replace("const empty = conversations.length === 0 && requests.length === 0;", "const empty = conversations.length === 0 && requests.length === 0;\n  if (empty) {\n    return (<div />);\n  }"))).toBe(false);
  });
});

describe("an exclusive card's video link is renewed before it runs out", () => {
  const feed = read("lib/sub/feed.ts");
  const card = read("features/sub/exclusive-feed.tsx");
  it("the refresh route also signs the first item's own file, and pages say how long media links live", () => {
    expect(feed).toMatch(/presignPrivateGet\(first\.object_key, MEDIA_TTL_SECONDS\)/);
    expect(feed).toMatch(/mediaTtl: MEDIA_TTL_SECONDS,/);
  });
  it("the card plays its renewed link, asking only when near the screen with an expired one", () => {
    expect(card).toMatch(/mediaUrl: media\.url,/);
    expect(card).toMatch(/if \(!near \|\| busy \|\| document\.hidden \|\| !mayAutoRefresh\(media\.birth, lastRenew\.current\)\) return;/);
    expect(card).toMatch(/\{ rootMargin: "600px 0px" \}/);
    // teeth: the frozen link that shipped
    expect(card).not.toMatch(/mediaUrl: post\.mediaUrl \?\? null,/);
  });
});

describe("exclusive uploads: nothing waits its turn", () => {
  const c = read("features/sub/sub-composer.tsx");
  it("the thumbnail and the blurred preview start beside the upload, not after it", () => {
    const send = c.slice(c.indexOf("const sendOne = async"));
    // 2026-11-01 (later): the original itself started at pick (features/sub/sub-upload.ts); the side work still starts first here
    expect(send.indexOf("makeThumb(it.file)")).toBeLessThan(send.indexOf("await originalUpload("));
    expect(send.indexOf("makeBlurClip(it.file")).toBeLessThan(send.indexOf("await originalUpload("));
    expect(send).toMatch(/await Promise\.all\(\[thumbing, blurring\]\)/);
  });
  it("two items go up at once, and one failing stops the rest", () => {
    expect(c).toMatch(/await Promise\.all\(\[lane\(\), lane\(\)\]\);/);
    expect(c).toMatch(/while \(!failed && nextIndex < items\.length\)/);
  });
  it("the files are still sent exactly as picked (no re-encode)", () => {
    const up = read("features/sub/sub-upload.ts");
    // one request (the file itself) or its own slices, never a re-encoded copy
    expect(up).toMatch(/await putSigned\(p\.uploadUrl, file, headers, \{ onProgress \}\);/);
    expect(up).toMatch(/const piece = file\.slice\(i \* partBytes, Math\.min\(file\.size, \(i \+ 1\) \* partBytes\)\);/);
  });
});

describe("the Feed header repaints when Reels gives the page back", () => {
  it("the deck's cleanup repaints the fixed header for one frame", () => {
    const reel = read("features/feed/reel-viewer.tsx");
    expect(reel).toMatch(/document\.body\.style\.overflowY = prevOverflow;[\s\S]{0,140}repaintFixedChrome\(\);/);
    expect(read("features/app-shell/app-topbar.tsx")).toMatch(/data-app-topbar=""/);
    const fix = read("features/app-shell/repaint-chrome.ts");
    // one frame only: set, then cleared on the next frame
    expect(fix).toMatch(/el\.style\.transform = "translateZ\(0\)";[\s\S]*el\.style\.transform = "";/);
  });
});

describe("a dropped connection never strands a page on the error screen", () => {
  const fb = read("features/app-shell/error-fallback.tsx");
  it("retrying fetches the page's data again before redrawing — and Try again does the same", () => {
    expect(fb).toMatch(/startTransition\(\(\) => \{\s*router\.refresh\(\);\s*reset\(\);\s*\}\)/);
    expect(fb).toMatch(/onClick=\{chunkError \? \(\) => window\.location\.reload\(\) : retry\}/);
    // teeth: reset() alone re-renders the same failed data
    expect(fb).not.toMatch(/onClick=\{chunkError \? \(\) => window\.location\.reload\(\) : reset\}/);
  });
  it("a network failure retries by itself, then loads the page once, and shows a spinner meanwhile", () => {
    expect(fb).toMatch(/const networkError = !chunkError && isNetworkError\(error\);/);
    expect(fb).toMatch(/window\.addEventListener\("online", go, \{ once: true \}\)/);
    expect(fb).toMatch(/shouldAutoReload\(sessionStorage\.getItem\(NETWORK_RETRY_KEY\), now\)/);
    expect(fb).toMatch(/if \(networkError && networkRecovering\) \{/);
  });
  it("the friends deck's actions answer a dropped connection in their toast, not the error screen", () => {
    const deck = read("features/friends/suggestion-deck.tsx");
    expect(deck).toMatch(/skipSuggestionAction\(person\.id\)\)\.catch\(\(\) => OFFLINE\)/);
    expect(deck).toMatch(/cancelFriendAction\(person\.id\)\.catch\(\(\) => OFFLINE\)/);
  });
});
