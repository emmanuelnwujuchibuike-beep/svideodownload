/**
 * Posting to Exclusive from the app. Each check runs on the real source and on a bad fixture, so it can fail.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { captionProblem, composeProblem, exclusiveFile, EXCLUSIVE_MAX_MEDIA, EXCLUSIVE_POST_RULE, pieceOf } from "./exclusive-compose";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const web = (p: string) => read(`../../../${p}`);

describe("what the composer accepts", () => {
  it("only the file types the server takes for Exclusive", () => {
    const server = web("lib/sub/posts.ts");
    const imgs = JSON.parse(/const IMAGE_EXT = new Set\((\[[^\]]*\])\)/.exec(server)![1]!) as string[];
    const vids = JSON.parse(/const VIDEO_EXT = new Set\((\[[^\]]*\])\)/.exec(server)![1]!) as string[];
    for (const m of ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]) expect(imgs).toContain(exclusiveFile(m)!.ext);
    for (const m of ["video/mp4", "video/quicktime", "video/webm"]) expect(vids).toContain(exclusiveFile(m)!.ext);
    expect(exclusiveFile("image/heic")).toBeNull();
    expect(exclusiveFile("application/pdf")).toBeNull();
    expect(Number(/const MAX_MEDIA = (\d+)/.exec(server)![1])).toBe(EXCLUSIVE_MAX_MEDIA);
  });
  it("1 to 10 files and a plain caption", () => {
    expect(composeProblem([], "")).toMatch(/Add a photo or video/);
    expect(composeProblem(Array.from({ length: 11 }, () => ({ mime: "image/jpeg" })), "")).toMatch(/up to 10/);
    expect(composeProblem([{ mime: "image/heic" }], "")).toMatch(/isn't a type/);
    expect(composeProblem([{ mime: "video/mp4" }], "Hi")).toBeNull();
    expect(captionProblem("<b>x</b>")).toMatch(/< or >/);
    expect(captionProblem("x".repeat(2201))).toMatch(/2,200/);
  });
  it("a big video's pieces cover every byte once", () => {
    const size = 100, part = 30;
    const pieces = [1, 2, 3, 4].map((n) => pieceOf(n, size, part));
    expect(pieces).toEqual([{ start: 0, length: 30 }, { start: 30, length: 30 }, { start: 60, length: 30 }, { start: 90, length: 10 }]);
  });
});

/** Words the iPhone app must never show while posting (App Review 3.1.1 / 3.1.3). */
export const sellingWords = (src: string): string[] => (src.match(/\$\{?\s*usd|\bprice\b|\bbuy\b|\bpurchase\b|frenzsave\.com|\bpay(s|ing)?\b/gi) ?? []).map((w) => w.toLowerCase());

describe("the composer never sells (Apple first)", () => {
  it("no price, no buying, no website pointer on the posting screen", () => {
    const screen = read("app/exclusive-new.tsx").replace(/\/\*\*[\s\S]*?\*\//, ""); // the doc comment explains the rule itself
    expect(sellingWords(screen)).toEqual([]);
    expect(sellingWords(JSON.stringify(read("features/exclusive/exclusive-compose.ts").match(/"[^"]*"/g)))).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(sellingWords('<AppText>Subscribers pay $5 — buy on frenzsave.com</AppText>')).toEqual(["pay", "buy", "frenzsave.com"]);
  });
  it("states the no-sexual-content rule above Post", () => {
    expect(EXCLUSIVE_POST_RULE).toMatch(/Sexual or explicit content isn't allowed/);
    expect(read("app/exclusive-new.tsx")).toMatch(/<Notice tone="info">\{EXCLUSIVE_POST_RULE\}<\/Notice>/);
  });
});

describe("files go only to the creator's private folder", () => {
  it("the uploader uses the Exclusive links, never the public media host, and sends a video's JPG still", () => {
    const up = read("features/exclusive/exclusive-upload.ts");
    expect(up).toMatch(/getApi\(\)\.exclusiveUploadLink\(kind, ext\)/);
    expect(up).toMatch(/exclusiveMultipart\(\{ action: "start"/);
    expect(up).not.toMatch(/presignUpload|uploadFile\(/);
    expect(up).toMatch(/thumbKey = still \? await single\(still, "image", "jpg"\)/);
  });
  it("the posting routes take the app's Bearer sign-in", () => {
    for (const r of ["app/api/sub/posts/route.ts", "app/api/sub/posts/upload/route.ts", "app/api/sub/posts/upload/multipart/route.ts"]) {
      const src = web(r);
      const post = src.slice(src.indexOf("export async function POST"));
      expect(post).toMatch(/const \{ user \} = await getRequestSupabase\(req\)/);
      expect(post).not.toMatch(/createClient\(\)/);
    }
  });
  it("the owner's card opens the composer in the app", () => {
    expect(read("features/exclusive/OwnerExclusive.tsx")).toMatch(/label="New exclusive post" icon="add" onPress=\{\(\) => router\.push\("\/exclusive-new"\)\}/);
    expect(read("app/_layout.tsx")).toMatch(/<Stack\.Screen name="exclusive-new"/);
  });
});
