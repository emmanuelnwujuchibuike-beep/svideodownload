import { afterEach, describe, expect, it, vi } from "vitest";

import {
  distinctVideos,
  preferCleanSnapMedia,
  snapFormat,
  snapItemId,
  stripSnapWatermark,
} from "./snapchat";

/**
 * Snapchat Spotlight watermark removal.
 *
 * Spotlight share pages serve a watermarked render (the `.27.` rendition, and a
 * `mo` query carrying `SpotlightSharing`); the same media is served clean at the
 * `.1034.` story-original rendition. The bug this suite pins: the rewrite only
 * matched a `/d/` media path, while Spotlight also serves from `/y/` — so a
 * `/y/` URL passed the watermark check and had nothing rewritten, and the file
 * downloaded WITH the watermark. That is the reported "Snapchat Spotlight still
 * downloads with watermarks".
 */
describe("stripSnapWatermark", () => {
  const watermarked = (dir: string) =>
    `https://cf-st.sc-cdn.net/${dir}/ABC123def.27.XYZtoken?mo=U3BvdGxpZ2h0U2hhcmluZw&uc=42`;

  it("strips the watermark on a /d/ Spotlight URL", () => {
    const out = stripSnapWatermark(watermarked("d"));
    expect(out).toContain(".1034.");
    expect(out).not.toContain(".27.");
    expect(out).not.toContain("mo=");
  });

  it("strips the watermark on a /y/ Spotlight URL — the case that was broken", () => {
    const out = stripSnapWatermark(watermarked("y"));
    expect(out, "the /y/ rendition was left watermarked").toContain(".1034.");
    expect(out).not.toContain(".27.");
    expect(out).not.toContain("mo=");
  });

  /*
    🔴 THIS TEST WAS INVERTED ON 2026-08-26, AND THE REASON MATTERS.

    The August version asserted the OPPOSITE — that bolt-gcdn is never
    rewritten — after probing the live clip snapchat.com/t/zWJDbGIN, where
    `.1034.` and every other rendition 404'd. That reasoning was sound for that
    clip and the conclusion drawn from it ("bolt-gcdn has no clean rendition")
    was too broad.

    It used to assert that bolt-gcdn is NEVER rewritten, from an August probe of
    one clip where `.1034.` 404'd. Re-probed against the owner's example
    (snapchat.com/t/OafU7rPV → bolt-gcdn/u/jRlgbOdOZ34pwjJoKVhTL.27.IRZXSOY):

      .27.   → 206 video/mp4 540×960  — Snapchat ghost + @handle burned in
      .1034. → 206 video/mp4 480×852  — same clip, overlay GONE

    Both frames were extracted and looked at. `.1034.` exists on bolt-gcdn for
    this clip and not for the other, so availability is PER-CLIP and a host
    allowlist cannot express it — which is exactly why some Spotlight downloads
    came out clean and others watermarked.

    The rewrite is therefore host-agnostic again, and the "does it exist?"
    question moved to `preferCleanSnapMedia`, which asks the CDN instead of
    guessing.
  */
  it("computes the clean candidate on ANY host, bolt-gcdn included", () => {
    const live =
      "https://bolt-gcdn.sc-cdn.net/y/ozcsuISdRBcfOKb3N9CKU.27.IRZXSOY?mo=U3BvdGxpZ2h0U2hhcmluZw&uc=46";
    const out = stripSnapWatermark(live);
    expect(out).toContain(".1034.");
    expect(out).not.toContain("mo=");
    expect(out).not.toContain("uc=");
  });

  it("detects the watermark from the SpotlightSharing media-option alone", () => {
    // A non-.27. rendition can still carry the sharing overlay via `mo`.
    const out = stripSnapWatermark(
      "https://cf-st.sc-cdn.net/y/ABC123def.99.tok?mo=U3BvdGxpZ2h0U2hhcmluZw",
    );
    expect(out).toContain(".1034.");
    expect(out).not.toContain("mo=");
  });

  it("leaves a clean story URL untouched", () => {
    const clean = "https://cf-st.sc-cdn.net/d/ABC123def.mp4";
    expect(stripSnapWatermark(clean)).toBe(clean);
  });

  it("leaves an already-clean .1034. URL untouched", () => {
    const clean = "https://cf-st.sc-cdn.net/y/ABC123def.1034.XYZtoken";
    expect(stripSnapWatermark(clean)).toBe(clean);
  });

  it("returns the input unchanged when it is not a URL", () => {
    expect(stripSnapWatermark("not a url")).toBe("not a url");
  });
});

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  preferCleanSnapMedia — the part that decides what is actually downloaded
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * `stripSnapWatermark` only says what the clean URL WOULD be. This asks the CDN
 * whether it is really there, because availability turned out to be per-clip.
 *
 * 🔴 Every failure path must return the ORIGINAL url. The August regression was
 * caused by handing the pipeline a `.1034.` that did not exist: the download
 * failed, the pipeline fell back to yt-dlp, and yt-dlp's Spotlight extractor
 * returns a watermarked render. A dead "clean" URL is strictly worse than a
 * live watermarked one, which is what these cases pin.
 */
describe("preferCleanSnapMedia", () => {
  const WATERMARKED =
    "https://bolt-gcdn.sc-cdn.net/u/abc123.27.TOK?mo=U3BvdGxpZ2h0U2hhcmluZw&uc=8";

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stubFetch = (impl: (url: string) => Partial<Response> | Promise<Partial<Response>>) => {
    const spy = vi.fn(async (input: RequestInfo, _init?: RequestInit) => {
      const out = await impl(String(input));
      return {
        ok: out.ok ?? true,
        headers: out.headers ?? new Headers({ "content-type": "video/mp4" }),
        ...out,
      } as Response;
    });
    vi.stubGlobal("fetch", spy);
    return spy;
  };

  it("uses the clean rendition when the CDN serves it as video", async () => {
    stubFetch(() => ({ ok: true, headers: new Headers({ "content-type": "video/mp4" }) }));
    const out = await preferCleanSnapMedia(WATERMARKED);
    expect(out).toContain(".1034.");
  });

  it("🔴 keeps the ORIGINAL when the clean rendition 404s", async () => {
    // The August regression, pinned: this is the clip where .1034. is absent.
    stubFetch(() => ({ ok: false, headers: new Headers() }));
    expect(await preferCleanSnapMedia(WATERMARKED)).toBe(WATERMARKED);
  });

  it("🔴 keeps the ORIGINAL when the rendition answers with an IMAGE", async () => {
    // `.256.` is a JPEG thumbnail that also returns 206 — accepting any 2xx
    // would silently swap the video for a still.
    stubFetch(() => ({ ok: true, headers: new Headers({ "content-type": "image/jpeg" }) }));
    expect(await preferCleanSnapMedia(WATERMARKED)).toBe(WATERMARKED);
  });

  it("keeps the ORIGINAL when the probe throws or times out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("aborted");
    }));
    expect(await preferCleanSnapMedia(WATERMARKED)).toBe(WATERMARKED);
  });

  it("makes NO request for an already-clean story URL", async () => {
    const spy = stubFetch(() => ({ ok: true }));
    const clean = "https://cf-st.sc-cdn.net/d/ABC123def.mp4";
    expect(await preferCleanSnapMedia(clean)).toBe(clean);
    // The cost argument for multi-snap stories depends on this: a story of ten
    // clean snaps must not fire ten probes.
    expect(spy).not.toHaveBeenCalled();
  });

  it("asks for ONE BYTE, not the file", async () => {
    const spy = stubFetch(() => ({ ok: true }));
    await preferCleanSnapMedia(WATERMARKED);
    const init = spy.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).Range).toBe("bytes=0-0");
  });
});

/**
 * ── The 19-tile bug ───────────────────────────────────────────────────────
 * Owner (2026-08-09), with a screenshot: a share link produced a picker of 19
 * items, every tile the same picture, none of them the right video.
 *
 * The blanket CDN scan was doing what it was told — collecting every
 * `sc-cdn.net` string on the page. A Snapchat page carries far more than its
 * story: poster images, preview renditions, and the SAME clip at several
 * qualities. Emitting one "Story N" per URL turned page furniture into a
 * download picker, which is worse than finding nothing: it is confidently
 * wrong and the member cannot tell which item is real.
 */
describe("distinctVideos — the scrape must not fabricate a story", () => {
  const CDN = "https://cf-st.sc-cdn.net";

  it("collapses several renditions of ONE clip to one item", () => {
    // Exactly the shape that produced 19 tiles: one media id, many renditions.
    const urls = [27, 1034, 256, 512].map((r) => `${CDN}/d/abc123.${r}.tok?sig=1`);
    expect(distinctVideos(urls)).toHaveLength(1);
  });

  it("drops posters and previews", () => {
    const urls = [
      `${CDN}/p/cover.jpg`,
      `${CDN}/p/thumb.png`,
      `${CDN}/d/abc123.1034.tok`,
      `${CDN}/p/preview.webp?sig=9`,
    ];
    expect(distinctVideos(urls)).toEqual([`${CDN}/d/abc123.1034.tok`]);
  });

  it("keeps genuinely different videos", () => {
    const urls = [`${CDN}/d/aaa.1034.tok`, `${CDN}/d/bbb.1034.tok`, `${CDN}/d/ccc.1034.tok`];
    expect(distinctVideos(urls)).toHaveLength(3);
  });

  it("ignores the signature when deciding what is distinct", () => {
    const urls = [`${CDN}/d/abc.1034.tok?sig=1&exp=1`, `${CDN}/d/abc.1034.tok?sig=2&exp=2`];
    expect(distinctVideos(urls)).toHaveLength(1);
  });

  it("handles extension-less Spotlight paths", () => {
    const urls = [`${CDN}/d/xyz`, `${CDN}/y/xyz`];
    // Same filename, so the same media served from two directories.
    expect(distinctVideos(urls)).toHaveLength(1);
  });

  it("returns nothing when the page held only images", () => {
    expect(distinctVideos([`${CDN}/p/a.jpg`, `${CDN}/p/b.png`])).toEqual([]);
  });

  it("handles an empty list", () => {
    expect(distinctVideos([])).toEqual([]);
  });

  it("preserves the first URL seen for each video", () => {
    const first = `${CDN}/d/abc.1034.tok`;
    expect(distinctVideos([first, `${CDN}/d/abc.27.tok`])).toEqual([first]);
  });
});

/**
 * ── The five-fix bug, pinned ──────────────────────────────────────────────
 * A story link kept returning duplicates, the wrong media, or nothing. Five
 * reasoned fixes failed because none of them ever touched a real page.
 *
 * The actual cause, found the moment a live page was fetched: Snapchat wraps
 * SOME string fields as `{ value: "..." }` and leaves others plain, inside the
 * same object. `snapUrls.mediaUrl` is a plain string; `snapId`,
 * `mediaPreviewUrl` and `snapTitle` are wrappers.
 *
 * Treating a wrapper as a string threw a TypeError, the surrounding try/catch
 * swallowed it, and extraction fell through to the blanket CDN scan — which is
 * what produced a picker of 19 identical wrong tiles. A crash in the good path
 * became garbage in the UI instead of an error anyone could see.
 *
 * The fixtures below use the EXACT shape observed on a live page.
 */
describe("wrapped {value} fields — the real page shape", () => {
  const CDN = "https://cf-st.sc-cdn.net";
  const liveSnap = (id: string, media: string) => ({
    // Wrapped, exactly as Snapchat sends it.
    snapId: { value: id },
    snapMediaType: 1,
    snapTitle: null,
    snapUrls: {
      // Plain string — in the SAME object as the wrappers above.
      mediaUrl: `${CDN}/d/${media}.1034.TOK?mo=abc`,
      mediaPreviewUrl: { value: `${CDN}/d/${media}.256.TOK?mo=xyz` },
      overlayUrl: null,
    },
  });

  it("reads a wrapped preview without throwing", () => {
    // The exact call that crashed and dumped extraction into the fallback.
    expect(() => snapFormat(liveSnap("a", "aaa"), 0, 3)).not.toThrow();
  });

  it("uses the wrapped preview as that snap's own cover", () => {
    const f = snapFormat(liveSnap("a", "aaa"), 0, 3);
    expect(f.thumbnail).toBe(`${CDN}/d/aaa.256.TOK?mo=xyz`);
    expect(f.directUrl).toContain("aaa.1034.TOK");
  });

  it("flags every snap of a multi-snap story as a separate item", () => {
    const f = snapFormat(liveSnap("a", "aaa"), 0, 3);
    expect(f.isSeparateItem).toBe(true);
    expect(f.label).toBe("Story 1");
  });

  it("does not flag a single-snap story as a batch", () => {
    expect(snapFormat(liveSnap("a", "aaa"), 0, 1).isSeparateItem).toBe(false);
  });

  it("survives a snap with no preview at all", () => {
    const bare = { snapId: { value: "x" }, snapMediaType: 1, snapUrls: { mediaUrl: `${CDN}/d/x.1034.T` } };
    expect(snapFormat(bare, 0, 2).thumbnail).toBeNull();
  });

  it("treats an image snap as an image", () => {
    const img = { ...liveSnap("i", "iii"), snapMediaType: 0 };
    const f = snapFormat(img, 0, 7);
    expect(f.kind).toBe("image");
    expect(f.ext).toBe("jpg");
  });

  /*
    Owner, 2026-12-14: "Snapchat story history clears after the stories have
    gone out." History keys on url+formatId+kind and the url is the profile's,
    so the formatId must name the SNAP, not its place in today's story.
  */
  it("gives tomorrow's first snap a different id from today's first snap", () => {
    const today = snapFormat(liveSnap("snapA", "aaa"), 0, 3);
    const tomorrow = snapFormat(liveSnap("snapB", "bbb"), 0, 3);
    expect(today.formatId).not.toBe(tomorrow.formatId);
  });

  it("keeps the same id for the same snap wherever it sits in the story", () => {
    expect(snapFormat(liveSnap("snapA", "aaa"), 0, 3).formatId).toBe(snapFormat(liveSnap("snapA", "aaa"), 2, 3).formatId);
  });

  it("falls back to the media file id, then the index, and stays url-safe", () => {
    expect(snapItemId(null, `${CDN}/d/abc123.1034.TOK?mo=x`, 4)).toBe("snap-abc123");
    expect(snapItemId(null, "", 4)).toBe("snap-4");
    expect(snapItemId("a/b c?d", "", 0)).toBe("snap-abcd");
  });
});

/*
  ── A Snapchat 404 that carries Snapchat's own page is a VERDICT ──────────────

  Owner, 2026-09-13: "https://snapchat.com/t/ypfUOJ0m — this link is showing
  this" (the generic could-not-fetch sentence). Probed live: status 404, the
  Next.js shell rendered with every `videoMetadata` field empty, Snapchat's own
  string "This Snap is no longer available". These pin the two halves of the
  fix — the verdict is thrown for exactly that shape, and NOT for a bare 404.
*/
describe("a 404 from Snapchat's own page is ContentUnavailableError", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function extractWith(status: number, body: string) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status, headers: { "content-type": "text/html" } })),
    );
    const { snapchatExtractor } = await import("./snapchat");
    return snapchatExtractor.extract("https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYanhzdmFiaWtxAZsoynkvAZsox1CWAAAAAQ");
  }

  const SHELL_404 =
    '<html><body><script id="__NEXT_DATA__" type="application/json">' +
    JSON.stringify({ props: { pageProps: { videoMetadata: { name: "", contentUrl: "" } } } }) +
    "</script></body></html>";

  it("🔴 throws the verdict, with a member-facing message, for 404 + Snapchat's shell", async () => {
    const { ContentUnavailableError } = await import("./types");
    await expect(extractWith(404, SHELL_404)).rejects.toBeInstanceOf(ContentUnavailableError);
    await expect(extractWith(404, SHELL_404)).rejects.toMatchObject({
      userMessage: expect.stringContaining("no longer available"),
    });
  });

  it("a bare 404 with no shell stays a plain ExtractionError, so the fallbacks still run", async () => {
    const { ContentUnavailableError, ExtractionError } = await import("./types");
    const p = extractWith(404, "not found");
    await expect(p).rejects.toBeInstanceOf(ExtractionError);
    await expect(p).rejects.not.toBeInstanceOf(ContentUnavailableError);
  });

  it("a 403 or 503 is never a verdict — those are what a wall looks like", async () => {
    const { ContentUnavailableError } = await import("./types");
    await expect(extractWith(403, SHELL_404)).rejects.not.toBeInstanceOf(ContentUnavailableError);
    await expect(extractWith(503, SHELL_404)).rejects.not.toBeInstanceOf(ContentUnavailableError);
  });
});

/*
  Owner, 2026-12-05: "why snapchat story link suddenly started downloading a whole profile upload instead of only the
  stories". Snapchat's page lost `__NEXT_DATA__`; the story now lives in the streamed data as the entry's `playback`,
  while the page's ld+json lists the profile's Spotlight and saved highlights. The blanket scan collected all of them.
  This fixture is the live page's shape (2026-12-05), cut down.
*/
describe("Snapchat's streamed page — a story link returns the story, never the profile", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  const cdn = (id: string) => `https://cf-st.sc-cdn.net/d/${id}.1034.IRZXSOY?mo=Gl0a&uc=75`;
  const furniture =
    '<script type="application/ld+json">' +
    JSON.stringify({ "@type": "VideoObject", contentUrl: cdn("SPOTLIGHTxx1") }) +
    '</script><script type="application/ld+json">' +
    JSON.stringify({ "@type": "ItemList", itemListElement: ["HIGHLIGHTa1", "HIGHLIGHTb2", "HIGHLIGHTc3"].map((id) => ({ "@type": "VideoObject", contentUrl: cdn(id) })) }) +
    "</script>";
  const playback = (items: { kind: string; id: string; src: string }[]) =>
    `<script>self.__next_f.push([1,${JSON.stringify(
      `2:[["$","$L27",null,{"entry":{"id":"STORY","playback":{"kind":"story","sequence":{"items":${JSON.stringify(items.map((i) => ({ ...i, posterSrc: cdn(`${i.id}poster`) })))}}}}}]]\n`,
    )}])</script>`;
  const story = [
    { kind: "video", id: "STORYsnap1", src: cdn("STORYsnap1") },
    { kind: "image", id: "STORYsnap2", src: "https://cf-st.sc-cdn.net/d/STORYsnap2.1034.IRZXSOY?uc=75" },
  ];

  async function extractPage(html: string) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } })));
    const { snapchatExtractor } = await import("./snapchat");
    return snapchatExtractor.extract("https://snapchat.com/t/HTXKu9D8");
  }

  it("reads the entry's playback: exactly the story's snaps, each its own item", async () => {
    const { playbackFromStream } = await import("./snapchat");
    const p = playbackFromStream(`<html>${furniture}${playback(story)}</html>`);
    expect(p?.kind).toBe("story");
    expect(p?.snaps.map((s) => s.snapMediaType)).toEqual([1, 0]);

    const r = await extractPage(`<html>${furniture}${playback(story)}</html>`);
    const urls = r.formats.map((f) => f.directUrl ?? "");
    expect(urls).toHaveLength(2);
    expect(urls.every((u) => u.includes("STORYsnap"))).toBe(true);
    expect(urls.some((u) => /SPOTLIGHT|HIGHLIGHT/.test(u))).toBe(false);
    expect(r.formats.map((f) => f.kind)).toEqual(["video", "image"]);
  });

  it("teeth: without the playback the blanket scan takes the profile's Spotlight and highlights — the reported bug", async () => {
    const r = await extractPage(`<html>${furniture}</html>`);
    expect(r.formats.some((f) => /SPOTLIGHT|HIGHLIGHT/.test(f.directUrl ?? ""))).toBe(true);
  });

  it("every tile shows its OWN snap, never the story's one cover (owner 2026-12-05: one cover = 'from the profile')", async () => {
    // the real page: posterSrc only on item 1, and it is ANOTHER snap's frame (the story cover)
    const items = [
      { kind: "video", id: "A", src: cdn("SNAPaaa"), posterSrc: "https://cf-st.sc-cdn.net/d/SNAPccc.256.IRZXSOY?mo=x" },
      { kind: "video", id: "B", src: cdn("SNAPbbb") },
      { kind: "image", id: "C", src: "https://cf-st.sc-cdn.net/d/SNAPccc.1034.IRZXSOY?uc=75" },
    ];
    const html = `<script>self.__next_f.push([1,${JSON.stringify(
      `2:[["$","$L27",null,{"entry":{"playback":{"kind":"story","sequence":{"items":${JSON.stringify(items)}}}}}]]\n`,
    )}])</script>`;
    const r = await extractPage(html);
    const thumbs = r.formats.map((f) => f.thumbnail);
    expect(thumbs).toEqual([
      "https://cf-st.sc-cdn.net/d/SNAPaaa.256.IRZXSOY",
      "https://cf-st.sc-cdn.net/d/SNAPbbb.256.IRZXSOY",
      expect.stringContaining("SNAPccc.1034."),
    ]);
    // teeth: all distinct — one shared picture on every tile is the reported bug
    expect(new Set(thumbs).size).toBe(3);
  });
});
