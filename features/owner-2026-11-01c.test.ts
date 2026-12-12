import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSoundMixArgs } from "@/lib/social/sound-mix-plan";

/*
  Owner, 2026-11-01 (third list): a profile video restarting once in Reels; choosing a sound failed with "the upload was
  interrupted" and should open an editor that can mute the video's own sound; the profile button kept its blur in Reels;
  video ads with sound on by default (History grid silent); the Landing and Download pages felt slow.
*/
const read = (p: string) => readFileSync(p, "utf8");

describe("a clip opened from a profile never restarts when the rest of the set arrives", () => {
  const deck = read("features/feed/reel-viewer.tsx");
  const feed = read("features/reels/reels-feed.tsx");
  it("the deck is not remounted for a new list; the clip on screen is found in it in the same render", () => {
    expect(feed).not.toMatch(/setDeckKey\(\(k\) => k \+ 1\)/);
    expect(deck).toMatch(/if \(slides !== prevSlides\) \{[\s\S]{0,400}s\.data\.id === was\.data\.id[\s\S]{0,120}setActive\(at\);/);
    // the scroll position follows before the paint
    expect(deck).toMatch(/useLayoutEffect\(\(\) => \{\s*const at = reanchorTo\.current;/);
  });
});

describe("the profile button follows the nav's Reels rule", () => {
  it("no live blur over a playing reel on the profile circle either (teeth: without the class it keeps the blur)", () => {
    const nav = read("features/app-shell/mobile-nav.tsx");
    const css = read("app/globals.css");
    // 2026-12-11 (owner's capsule design): Profile sits INSIDE the bar, so it takes the bar's Reels rule — the bar carries
    // the immersive class over a reel, and that bar has no backdrop blur there
    const ok = (src: string, sheet: string) =>
      /immersive && "liquid-glass--dark frenz-nav-glass--immersive \[&_\.nav-ink\]:!text-white\/85",/.test(src) &&
      /<span aria-hidden className="fz-nav-divider" \/>[\s\S]{0,1600}aria-label="Profile"[\s\S]{0,1200}<\/Link>\s*<\/nav>/.test(src) &&
      /\.fz-nav-bar\.frenz-nav-glass--immersive \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/.test(sheet);
    expect(ok(nav, css)).toBe(true);
    // teeth: the bar losing its Reels class, Profile moved outside the bar, or the blur back over the reel all fail
    expect(ok(nav.replace(`immersive && "liquid-glass--dark frenz-nav-glass--immersive [&_.nav-ink]:!text-white/85",`, ""), css)).toBe(false);
    expect(ok(nav.replace("</Link>\n      </nav>", "</Link>\n      </nav>\n      <span />").replace(/<\/Link>\s*<\/nav>/, "</nav></Link>"), css)).toBe(false);
    expect(ok(nav, css.replace(".fz-nav-bar.frenz-nav-glass--immersive {\n    -webkit-backdrop-filter: none;", ".fz-nav-bar.frenz-nav-glass--immersive {\n    -webkit-backdrop-filter: blur(22px);"))).toBe(false);
  });
});

describe("an upload rides out a short drop", () => {
  it("retries with pauses and a fresh link, waiting for the connection when offline", () => {
    const up = read("lib/storage/client-upload.ts");
    expect(up).toMatch(/const RETRY_PAUSES_MS = \[1500, 4000\] as const;/);
    expect(up).toMatch(/if \(!retryable\(e\) \|\| attempt >= RETRY_PAUSES_MS\.length\) throw e;/);
    expect(up).toMatch(/await settle\(RETRY_PAUSES_MS\[attempt\]!\);\s*plan = await presignUpload/);
    expect(up).toMatch(/window\.addEventListener\("online", done\);/);
  });
});

describe("the sound editor: the video's own sound muted or kept", () => {
  it("replace (default) maps the sound's audio; keep mixes both tracks", () => {
    const replace = buildSoundMixArgs("v.mp4", "s.m4a", "o.mp4");
    expect(replace.join(" ")).toContain("-map 0:v:0 -map 1:a:0");
    expect(replace.join(" ")).not.toContain("amix");
    const keep = buildSoundMixArgs("v.mp4", "s.m4a", "o.mp4", { keepOriginal: true });
    expect(keep.join(" ")).toMatch(/-filter_complex \[0:a\]\[1:a\]amix=inputs=2:duration=first[^ ]* -map 0:v:0 -map \[aout\]/);
  });
  it("a video with no sound of its own still gets the added sound (the mix falls back to replace)", () => {
    const w = read("server/services/sound-mix-service.ts");
    expect(w).toMatch(/buildSoundMixArgs\(t\.videoUrl, t\.soundUrl, out, \{ keepOriginal: true \}\), MIX_TIMEOUT_MS\)\.catch\(\(\) =>\s*run\(FFMPEG, buildSoundMixArgs\(t\.videoUrl, t\.soundUrl, out\), MIX_TIMEOUT_MS\)/);
  });
  it("the choice travels composer → publish → post, in its own write (a missing column never costs the post its sound)", () => {
    expect(read("features/create/surfaces/reel-composer.tsx")).toMatch(/keepOriginalAudio: keepOriginal/);
    expect(read("features/create/composer-core.ts")).toMatch(/\.\.\.\(soundId && keepOriginalAudio \? \{ keepOriginalAudio: true \} : \{\}\)/);
    const api = read("app/api/stories/route.ts");
    expect(api).toMatch(/keepOriginalAudio: z\.boolean\(\)\.optional\(\)/);
    expect(api).toMatch(/if \(keepOriginalAudio\) \{\s*await admin\.from\("posts"\)\.update\(\{ sound_keep_original: true \}\)/);
    expect(read("lib/social/sound-mix.ts")).toMatch(/if \(res\.error\) res = await read\("id, publisher_id, media_url, sound_id"\);/);
    expect(read("supabase/migrations/0314_sound_keep_original.sql")).toMatch(/add column if not exists sound_keep_original boolean not null default false/);
  });
  it("the editor previews the sound over the video, the switch muting or keeping the video's sound", () => {
    const c = read("features/create/surfaces/reel-composer.tsx");
    expect(c).toMatch(/role="switch"\s*aria-checked=\{keepOriginal\}/);
    expect(c).toMatch(/v\.muted = !keepOriginal;/);
    expect(c).toMatch(/<audio ref=\{previewAudio\} src=\{sound\.audioUrl\}/);
  });
});

describe("the migration is safe for the runner", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("no ';' inside a quoted string (the runner splits on it)", () => {
    const sql = read("supabase/migrations/0314_sound_keep_original.sql");
    const quoted = sql.match(/'[^']*'/g) ?? [];
    expect(quoted.some((q) => q.includes(";"))).toBe(false);
  });
});
