"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { getMedia, mediaKey, saveMedia } from "@/features/downloads/local-media";
import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { getSessionMedia, keepSessionMedia } from "@/features/history/private/session-media";
import type { MediaKind } from "@/types";

/**
 * A History tile's picture when the original one is gone (owner, 2026-12-14: Snapchat story history "shouldn't expire
 * on the server and device, so nothing should clear it").
 *
 * A source CDN's thumbnail link expires (Snapchat's within a day) and the device keeps only the newest 200 of them
 * (thumb-keep.ts). The FILE itself is still here — on the device, or in the member's vault (lib/vault/vault.ts) — so
 * the picture is made from it: one frame, drawn small, saved next to the file under `thumb:<key>`. Made ONCE: every
 * later visit paints the small saved picture and never decodes the video again (no repeated work, no heat).
 *
 * Nothing runs until the tile is near the screen, and a tile with nothing to draw from keeps the plain icon.
 */
const THUMB_WIDTH = 320;
const thumbKey = (key: string) => `thumb:${key}`;

type Item = { url: string; formatId: string; kind: MediaKind; private?: boolean };

/** One frame of `src` (a blob: or a CORS-readable link), drawn THUMB_WIDTH wide, as a JPEG. */
function drawFrame(src: string, kind: MediaKind): Promise<Blob | null> {
  return new Promise((resolve) => {
    const done = (el: HTMLImageElement | HTMLVideoElement, w: number, h: number) => {
      try {
        if (!w || !h) return resolve(null);
        const c = document.createElement("canvas");
        c.width = THUMB_WIDTH;
        c.height = Math.round((h / w) * THUMB_WIDTH);
        const ctx = c.getContext("2d");
        if (!ctx) return resolve(null);
        ctx.drawImage(el, 0, 0, c.width, c.height);
        c.toBlob((b) => resolve(b), "image/jpeg", 0.8);
      } catch {
        resolve(null); // a tainted canvas or a decode failure: keep the icon
      }
    };
    const timer = setTimeout(() => resolve(null), 15_000);
    if (kind === "image") {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        clearTimeout(timer);
        done(img, img.naturalWidth, img.naturalHeight);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
      return;
    }
    if (kind === "audio") {
      clearTimeout(timer);
      return resolve(null);
    }
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const stop = () => {
      v.removeAttribute("src");
      v.load();
    };
    v.onloadeddata = () => {
      // a frame just in, not the black first one
      v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      clearTimeout(timer);
      done(v, v.videoWidth, v.videoHeight);
      stop();
    };
    v.onerror = () => {
      clearTimeout(timer);
      stop();
      resolve(null);
    };
    v.src = src;
  });
}

/** The member's kept copy as a short-lived link, or null (a guest, nothing kept, or offline). */
async function vaultLink(item: Item): Promise<string | null> {
  if (typeof document === "undefined" || !hasAuthCookie() || !/^https?:\/\//.test(item.url)) return null;
  try {
    const q = new URLSearchParams({ url: item.url, formatId: item.formatId, kind: item.kind });
    const res = await fetch(`/api/vault?${q.toString()}`, { cache: "no-store" });
    if (!res.ok) return null;
    return ((await res.json()) as { url?: string }).url ?? null;
  } catch {
    return null;
  }
}

async function makeThumb(item: Item): Promise<Blob | null> {
  if (item.kind === "audio") return null;
  const key = mediaKey(item.url, item.formatId, item.kind);
  // a Private item: its picture lives in memory for the unlocked session only (never on the device)
  const saved = item.private ? getSessionMedia(thumbKey(key)) : await getMedia(thumbKey(key));
  if (saved) return saved;
  let pic: Blob | null = null;
  const file = item.private ? getSessionMedia(key) : await getMedia(key);
  if (file) {
    const local = URL.createObjectURL(file);
    try {
      pic = await drawFrame(local, item.kind);
    } finally {
      URL.revokeObjectURL(local);
    }
  } else {
    const link = await vaultLink(item);
    if (link) pic = await drawFrame(link, item.kind);
  }
  // a Private History item's picture is never kept on the device
  if (pic && item.private) keepSessionMedia(thumbKey(key), pic);
  else if (pic) await saveMedia(thumbKey(key), pic, { warm: false }).catch(() => undefined);
  return pic;
}

export function DeviceThumb({ item, className, fallback }: { item: Item; className?: string; fallback: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(null);

  const { url, formatId, kind } = item;
  const isPrivate = !!item.private;
  useEffect(() => {
    const el = box.current;
    // 🔴 `private` rides along: without it a Private item's frame was saved to the device
    const item = { url, formatId, kind, private: isPrivate };
    if (!el || item.kind === "audio") return;
    let live = true;
    let made: string | null = null;
    const run = () =>
      void makeThumb(item)
        .then((b) => {
          if (!b || !live) return;
          made = URL.createObjectURL(b);
          setSrc(made);
        })
        .catch(() => undefined);
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        run();
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, formatId, kind, isPrivate]);

  return (
    <div ref={box} className={className}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a blob: picture made on the device
        <img src={src} alt="" decoding="async" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">{fallback}</div>
      )}
    </div>
  );
}
