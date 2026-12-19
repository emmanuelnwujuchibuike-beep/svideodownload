/**
 * Owner 2026-12-19: "the comment still lacks a lot, stickers sending and creating, voice comment, image comment".
 * Each check runs on the real source and on a bad fixture, so it can fail.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { COMMENT_VOICE_MAX_MS, isVideoStickerId, stickerGlyph, STICKERS, VIDEO_STICKER_MAX_MS, videoStickerProblem } from "./comment-stickers";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const web = (p: string) => read(`../../../${p}`);

describe("stickers match the website's", () => {
  it("the same ids and glyphs, in the same order", () => {
    const site = [...web("lib/social/stickers.ts").matchAll(/\{ id: "([^"]+)", glyph: "([^"]+)"/g)].map((m) => `${m[1]}=${m[2]}`);
    expect(site.length).toBeGreaterThan(20);
    expect(STICKERS.map((s) => `${s.id}=${s.glyph}`)).toEqual(site);
  });
  it("glyphs and video sticker ids", () => {
    expect(stickerGlyph("fire")).toBe("🔥");
    expect(stickerGlyph("nope")).toBeNull();
    expect(isVideoStickerId("vs:0b6c4c1e-9a1f-4c55-9b0e-1d2f3a4b5c6d")).toBe(true);
    expect(isVideoStickerId("fire")).toBe(false);
  });
  it("the limits are the server's", () => {
    expect(web("lib/social/video-stickers.ts")).toMatch(new RegExp(`VIDEO_STICKER_MAX_MS = ${VIDEO_STICKER_MAX_MS.toLocaleString("en-US").replace(",", "_")}`));
    expect(web("app/api/stickers/video/route.ts")).toMatch(/width: z\.number\(\)\.int\(\)\.min\(32\)\.max\(640\)/);
    expect(web("lib/media/comment-recording.ts")).toMatch(new RegExp(`VOICE_MAX_MS = ${COMMENT_VOICE_MAX_MS.toLocaleString("en-US").replace(",", "_")}`));
  });
  it("a clip the server would refuse is refused first, with a reason", () => {
    expect(videoStickerProblem({ durationMs: 2500, width: 480, height: 480 })).toBeNull();
    expect(videoStickerProblem({ durationMs: 5000, width: 480, height: 480 })).toMatch(/3 seconds/);
    expect(videoStickerProblem({ durationMs: 2000, width: 1080, height: 1920 })).toMatch(/too big/);
    expect(videoStickerProblem({ durationMs: 100, width: 480, height: 480 })).toMatch(/too short/);
  });
});

/** What the comment box must offer; each missing piece is named. */
export const composerGaps = (src: string): string[] => {
  const out: string[] = [];
  if (!/<StickerPanel[\s\S]{0,200}void deliver\("", \{ sticker \}\)/.test(src)) out.push("stickers");
  if (!/accessibilityLabel="Record a voice comment"/.test(src) || !/deliver\("", \{ voiceUrl, voiceDurationMs: a\.durationMs, voiceWaveform/.test(src)) out.push("voice");
  if (!/pickMedia\(\{ source: "library", filter: "image", max: 1 \}\)/.test(src) || !/deliver\(body, \{ \.\.\.toolExtras\(attached\), \.\.\.\(imageUrl \? \{ imageUrl \} : \{\}\) \}\)/.test(src)) out.push("picture");
  // the website's other tools (features/social/comments.tsx Composer): mood, AI assist, location, @mentions, quote, poll
  if (!/<MoodChips /.test(src) || !/moodOf\(c\.mood\)/.test(src)) out.push("mood");
  if (!/<AssistPanel /.test(src)) out.push("ai assist");
  if (!/currentPlace\(\)/.test(src) || !/placeLine\(c\.location\)/.test(src)) out.push("location");
  if (!/<MentionList /.test(src)) out.push("mentions");
  if (!/c\.quotedComment/.test(src) || !/onQuote\(c\)/.test(src)) out.push("quote");
  if (!/onCreatePoll\(\)/.test(src)) out.push("poll");
  if (!/<VoiceBubble url=\{c\.voiceUrl\}/.test(src) || !/<StickerClip uri=\{c\.stickerMedia\.videoUrl\}/.test(src) || !/<VideoReply uri=\{c\.videoUrl\}/.test(src)) out.push("showing them");
  return out;
};

describe("the comment box", () => {
  it("sends stickers, voice notes and pictures, and shows every kind", () => {
    expect(composerGaps(read("features/comments/CommentParts.tsx"))).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(composerGaps("<TextInput />")).toEqual(["stickers", "voice", "picture", "mood", "ai assist", "location", "mentions", "quote", "poll", "showing them"]);
  });
  it("both comment lists pass the extras to the website's route", () => {
    for (const f of ["features/comments/CommentsSheet.tsx", "app/post/[id].tsx"]) expect(read(f)).toMatch(/onSend=\{async \(body, extras\) => \{\s*const r = await getApi\(\)\.addComment\(.*, extras\)/);
    const route = web("app/api/posts/[id]/comments/route.ts");
    for (const k of ["sticker", "imageUrl", "voiceUrl", "voiceDurationMs", "voiceWaveform", "mood", "quotedCommentId", "locationLat", "locationLng", "locationLabel"]) expect(route).toMatch(new RegExp(`\\b${k}: z\\.`));
  });
  it("the post page draws the poll and the routes the new tools call take the app's sign-in", () => {
    expect(read("app/post/[id].tsx")).toMatch(/<PostPollCard /);
    expect(read("app/post/[id].tsx")).toMatch(/onCreatePoll=\{post\.isOwner \?/);
    for (const r of ["app/api/posts/[id]/poll/route.ts", "app/api/posts/[id]/poll/vote/route.ts", "app/api/comments/assist/route.ts"]) {
      const src = web(r);
      expect(src, r).toMatch(/await getRequestSupabase\(request\)/);
      expect(src, r).not.toMatch(/createClient\(\)/);
    }
  });
  it("making a sticker uses the website's route, and the sticker routes take the app's sign-in", () => {
    expect(read("features/comments/make-sticker.ts")).toMatch(/getApi\(\)\.createVideoSticker\(/);
    for (const r of ["app/api/stickers/route.ts", "app/api/stickers/video/route.ts"]) {
      const src = web(r);
      expect(src).toMatch(/await getRequestSupabase\(request\)/);
      expect(src).not.toMatch(/createClient\(\)/);
    }
  });
  it("the voice recorder in the solid comment sheet is not glass", () => {
    const rec = read("features/chat/VoiceRecorder.tsx");
    expect(rec).toMatch(/solid \? <View style=\{\[style, \{ backgroundColor: theme\.colors\.fill \}\]\}>/);
    expect(read("features/comments/CommentParts.tsx")).toMatch(/<VoiceRecorder\s+solid/);
  });
});
