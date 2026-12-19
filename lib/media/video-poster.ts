"use client";

import { isDarkFrame, posterTimes } from "./poster-frame";

export interface VideoPosterResult {
  blob: Blob | null;
  /** The clip's own natural pixel size, read from the SAME `<video>` element
   *  this function already loads to grab the poster frame — no separate pass.
   *  Null whenever `blob` is (metadata never loaded, or grabbing failed). */
  width: number | null;
  height: number | null;
}

/**
 * Capture a JPEG cover image from the first early frame of a video File that isn't dark, entirely in
 * the browser. Used so every uploaded video/reel has a real poster — the cover
 * shows on the profile grid, the feed and the reel viewer instead of a blank
 * placeholder. Best-effort: resolves `blob: null` if the frame can't be
 * grabbed (the post is still created, just without a captured cover).
 *
 * 🔴 Also returns the clip's natural width/height (owner, 2026-08-17: "it
 * still glitches and show a wrong size... whenever i enter" — the feed's
 * media box was falling back to a generic aspect-ratio guess for every
 * native upload because nothing captured the real dimensions client-side,
 * despite this function already reading `video.videoWidth`/`videoHeight`
 * internally to size the poster canvas). Every existing call site only ever
 * used the return value as a `Blob | null` — see `composer-core.ts`/
 * `story-studio.tsx` for the updated destructuring.
 */
export function captureVideoPoster(file: File): Promise<VideoPosterResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: VideoPosterResult, url?: string) => {
      if (settled) return;
      settled = true;
      if (url) URL.revokeObjectURL(url);
      resolve(result);
    };
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.src = url;

      // 🔴 Skip a dark opening (owner 2026-12-19: "the cover should use the starting image not the starting video").
      // A video that opens on black gave a black cover, shown as a black tile in Explore and on Profile. Each early
      // time is tried in turn and the first frame that isn't dark wins; if every one is dark, the first is kept.
      let times: number[] = [];
      let tried = 0;
      let firstBlob: Blob | null = null;
      const grab = () => {
        try {
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (!w || !h) return finish({ blob: null, width: null, height: null }, url);
          const scale = Math.min(1, 720 / w);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(w * scale);
          canvas.height = Math.round(h * scale);
          const ctx = canvas.getContext("2d");
          if (!ctx) return finish({ blob: null, width: w, height: h }, url);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          let dark = false;
          try {
            dark = isDarkFrame(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
          } catch {
            dark = false; // a tainted canvas can't be read: keep this frame
          }
          tried += 1;
          const next = times[tried];
          canvas.toBlob((b) => {
            if (!dark || next === undefined) return finish({ blob: dark ? (firstBlob ?? b) : b, width: w, height: h }, url);
            if (!firstBlob) firstBlob = b;
            try {
              video.currentTime = next;
            } catch {
              finish({ blob: firstBlob, width: w, height: h }, url);
            }
          }, "image/jpeg", 0.82);
        } catch {
          finish({ blob: null, width: null, height: null }, url);
        }
      };

      video.onerror = () => finish({ blob: null, width: null, height: null }, url);
      /*
        🔴 SEEK ON METADATA, NOT ON loadeddata (2026-10-06). Four member videos
        published with no cover. iOS Safari does not fire `loadeddata` for a
        `preload="metadata"` element until it plays, so this waited for an
        event that never came and the safety net returned no poster. A seek
        is what makes iOS fetch and decode the frame, and seeking needs only
        the metadata. Whichever of the two events arrives first starts it.
      */
      let seeking = false;
      const seek = () => {
        if (seeking) return;
        seeking = true;
        // Seek ~0.5s+ in (never the very first frame) so we don't capture the
        // black leading frame that made covers look corrupted.
        times = posterTimes(video.duration || 0);
        const t = times[0] ?? 0.2;
        // Double rAF ensures the seeked frame has actually painted before we draw.
        video.onseeked = () => requestAnimationFrame(() => requestAnimationFrame(grab));
        try {
          video.currentTime = t;
        } catch {
          grab();
        }
      };
      video.onloadedmetadata = seek;
      video.onloadeddata = seek;
      // Safety net if events never fire — 12 s, a big file on a slow phone decodes slowly.
      setTimeout(() => finish({ blob: firstBlob, width: firstBlob ? video.videoWidth || null : null, height: firstBlob ? video.videoHeight || null : null }, url), 12_000);
    } catch {
      finish({ blob: null, width: null, height: null });
    }
  });
}
