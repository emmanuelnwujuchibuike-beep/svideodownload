import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/* Owner 2026-12-18: "put the comment sheet on the bottom of the reels so the media doesn't zoom". */
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** Problems with how Reels opens comments: a new page (the reel shrinks behind it) or a dead button. */
export const reelCommentProblems = (src: string): string[] => {
  const out: string[] = [];
  if (/router\.push\([^)]*\/post\//.test(src)) out.push("opens the post page");
  if (!/label="Comments"[\s\S]{0,80}onPress=\{\(\) => onComments\(item\)\}/.test(src)) out.push("button does nothing");
  if (!/<CommentsSheet/.test(src)) out.push("no sheet");
  return out;
};

describe("Reels comments", () => {
  it("open in a sheet over the reel, not a new page", () => {
    expect(reelCommentProblems(read("app/reels.tsx"))).toEqual([]);
  });
  it("the sheet slides up from the bottom and shares the post page's comments and box", () => {
    const sheet = read("features/comments/CommentsSheet.tsx");
    expect(sheet).toMatch(/<Sheet[\s\S]*tall/);
    // not liquid glass: an opaque card, never a glass surface
    expect(sheet).toMatch(/<Sheet[^>]*\bsolid\b/);
    expect(sheet).not.toMatch(/Glass|BlurView/);
    expect(read("components/Sheet.tsx")).toMatch(/backgroundColor: solid \? theme\.colors\.surface/);
    expect(sheet).toMatch(/CommentRow/);
    expect(sheet).toMatch(/CommentComposer/);
    expect(read("app/post/[id].tsx")).toMatch(/from "@\/features\/comments\/CommentParts"/);
  });
  it("the check has teeth", () => {
    expect(reelCommentProblems('label="Comments" count={n} />')).toEqual(["button does nothing", "no sheet"]);
    expect(reelCommentProblems('router.push(`/post/${id}`) label="Comments" onPress={() => onComments(item)} <CommentsSheet')).toContain("opens the post page");
  });
});

/* Owner 2026-12-19: "the comment sheet at the bottom, the gift and all from the website" — the website's ViewerCommentBar. */
export const reelFootProblems = (src: string): string[] => {
  const out: string[] = [];
  // the shared bar (features/comments/CommentBar.tsx), also under the Explore viewer
  if (!/<CommentBar\b/.test(src)) out.push("no comment bar");
  if (!/<CommentBar[\s\S]{0,300}onComments=\{\(\) => onComments\(item\)\}/.test(src)) out.push("bar doesn't open the comments sheet");
  if (!/<GiftSheet[\s\S]*?postId=\{giftFor\?\.id \?\? null\}/.test(src)) out.push("no reel gift");
  if (!/\(\) => onGift\(item\)/.test(src)) out.push("gift button does nothing");
  if (!/onPress=\{\(\) => onFollow\(item\)\}/.test(src)) out.push("no follow");
  return out;
};

describe("Reels foot, as on the website", () => {
  it("a comment bar opening the sheet, a gift button and Follow by the name", () => {
    expect(reelFootProblems(read("app/reels.tsx"))).toEqual([]);
    const bar = read("features/comments/CommentBar.tsx");
    expect(bar).toMatch(/Add a comment…/);
    expect(bar).toMatch(/disabled=\{!onComments\}\s*onPress=\{onComments\}/);
  });
  it("the check has teeth", () => {
    expect(reelFootProblems("<View />")).toEqual(["no comment bar", "bar doesn't open the comments sheet", "no reel gift", "gift button does nothing", "no follow"]);
  });
});
