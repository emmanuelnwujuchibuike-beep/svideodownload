"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { NEUTRAL_EDIT, type PhotoEdit } from "@/features/create/photo-editor";
import { captureVideoPoster } from "@/lib/media/video-poster";
import { readImageSize } from "@/lib/media/read-image-size";
import { markJustPublished } from "@/lib/social/just-published";
import { holdPickedFile, reportUploadFailure, uploadPostMedia } from "@/lib/storage/client-upload";
import { createClient } from "@/lib/supabase/client";

import { cancelUploadAhead, getUploadAhead, releaseUploadAhead, startUploadAhead } from "./upload-ahead";

/**
 * Shared MECHANICS for the three create surfaces (/create/post, /create/reel,
 * /create/story) — file validation, object-URL lifecycle, poster capture,
 * upload and publish.
 *
 * Deliberately contains ZERO presentation. The owner's split
 * ("all shouldnt use one global editor style sheet") is about the SURFACE:
 * Post, Reel and Story each own their own layout, chrome and styling. What they
 * legitimately share is the upload pipeline — that's one network contract
 * (`POST /api/stories`), and forking it three ways would just mean three places
 * to fix the next upload bug. Nothing in this file renders anything.
 */

export const MAX_BYTES = 100 * 1024 * 1024;
export const MAX_ITEMS = 20;

/** One item of a (possibly multi-media) composition. Edits are non-destructive:
 *  the original file + parameter object are kept; `file`/`display` hold the
 *  baked result after Apply. */
export interface AlbumItem {
  id: string;
  file: File;
  original: File;
  kind: "image" | "video";
  /** Object URL of the ORIGINAL (the photo editor always derives from this). */
  preview: string;
  /** Object URL currently shown (edited output, or the original). */
  display: string;
  edit: PhotoEdit;
}

export type Destination = "post" | "reel" | "story" | "both";

/** What a surface will accept from the file picker. */
export type MediaFilter = "any" | "video" | "image";

export interface MediaRules {
  filter: MediaFilter;
  /** Hard cap on items. Reels and Stories are single-media by product rule. */
  maxItems: number;
  /** Message shown when a file is rejected by `filter`. */
  rejectMessage: string;
}

export const POST_RULES: MediaRules = {
  filter: "any",
  maxItems: MAX_ITEMS,
  rejectMessage: "Please choose photos or videos.",
};

// Reels are single-video by product rule — the feed/reels split (posts.format)
// and /api/stories both enforce "any album publishes to the feed, never Reels".
// The surface refuses the file up front rather than silently redirecting the
// user's Reel to the feed at publish time.
export const REEL_RULES: MediaRules = {
  filter: "video",
  maxItems: 1,
  rejectMessage: "Reels are videos — pick a video to continue.",
};

export const STORY_RULES: MediaRules = {
  filter: "any",
  maxItems: 1,
  rejectMessage: "Please choose a photo or video.",
};

function revoke(it: AlbumItem) {
  URL.revokeObjectURL(it.preview);
  if (it.display !== it.preview) URL.revokeObjectURL(it.display);
}

/**
 * Media selection state + object-URL lifecycle for one composer surface.
 * `rules` decides what's accepted and how many.
 */
export function useComposerMedia(rules: MediaRules) {
  const [items, setItems] = useState<AlbumItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  // Revoke every outstanding object URL when the surface unmounts. A create
  // route is a real page now, so leaving it (back gesture, nav) unmounts us —
  // without this each visit would leak every preview it ever created.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(
    () => () => {
      itemsRef.current.forEach(revoke);
      // A composer left mid-upload must not keep sending in the background
      // with nobody to publish it.
      itemsRef.current.forEach((it) => cancelUploadAhead(it.id));
    },
    [],
  );

  /*
    🔴 ASYNC NOW, AND THE CALLER RESETS ITS FILE INPUT ONLY AFTER THIS RESOLVES (owner, 2026-11-01: "I can't post
    videos anywhere … only image can post"). A picked VIDEO is copied into the page's memory first
    (lib/storage/client-upload.ts holdPickedFile): iOS hands the page a temporary copy of a library video and may delete
    it before the upload runs — the preview kept playing while the upload failed with Safari's bare "Load failed".
  */
  const accept = useCallback(
    async (files: FileList | File[] | null | undefined): Promise<void> => {
      if (!files || files.length === 0) return;
      const picked = Array.from(files);
      const list: File[] = [];
      let localErr: string | null = null;
      for (const f of picked) {
        if (!f.type.startsWith("video/")) {
          list.push(f);
          continue;
        }
        try {
          list.push(await holdPickedFile(f));
        } catch (e) {
          localErr = e instanceof Error ? e.message : "Couldn't read that video. Pick it again.";
          reportUploadFailure("compose-pick", e, f);
        }
      }
      const fresh: AlbumItem[] = [];

      for (const f of list) {
        const isVideo = f.type.startsWith("video/");
        const isImage = f.type.startsWith("image/");
        const kindOk =
          rules.filter === "any" ? isVideo || isImage : rules.filter === "video" ? isVideo : isImage;
        if (!kindOk) {
          localErr = rules.rejectMessage;
          continue;
        }
        if (f.size > MAX_BYTES) {
          localErr = `"${f.name}" is over 100 MB — skipped.`;
          continue;
        }
        if (itemsRef.current.length + fresh.length >= rules.maxItems) {
          localErr =
            rules.maxItems === 1
              ? "One at a time here — pick a single file."
              : `Up to ${rules.maxItems} items per post.`;
          break;
        }
        const url = URL.createObjectURL(f);
        fresh.push({
          id: crypto.randomUUID(),
          file: f,
          original: f,
          kind: isVideo ? "video" : "image",
          preview: url,
          display: url,
          edit: NEUTRAL_EDIT,
        });
      }

      setErr(localErr);
      if (fresh.length === 0) return;
      // Owner, 2026-09-13: "posting a video takes too long". A video's upload
      // begins HERE, the moment it is picked — see upload-ahead.ts.
      for (const it of fresh) if (it.kind === "video") startUploadAhead(it.id, it.file);
      setItems((prev) => {
        setActiveIdx(prev.length); // jump to the first newly added item
        return [...prev, ...fresh];
      });
    },
    [rules],
  );

  const remove = useCallback((id: string) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      if (idx === -1) return prev;
      revoke(prev[idx]!);
      cancelUploadAhead(id);
      const next = prev.filter((i) => i.id !== id);
      setActiveIdx((a) => Math.max(0, Math.min(a > idx ? a - 1 : a, next.length - 1)));
      return next;
    });
  }, []);

  /** Replace one item's baked output after a photo edit (non-destructive). */
  const applyEdit = useCallback((id: string, blob: Blob, edit: PhotoEdit) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        if (it.display !== it.preview) URL.revokeObjectURL(it.display);
        const edited = new File([blob], it.original.name.replace(/\.\w+$/, "") + "-edited.jpg", {
          type: "image/jpeg",
        });
        return { ...it, file: edited, display: URL.createObjectURL(edited), edit };
      }),
    );
  }, []);

  /** Move the active item one step (item 0 is the cover). */
  const move = useCallback(
    (dir: -1 | 1) => {
      const from = activeIdx;
      const to = from + dir;
      setItems((prev) => {
        if (to < 0 || to >= prev.length) return prev;
        const next = [...prev];
        const [it] = next.splice(from, 1);
        next.splice(to, 0, it!);
        return next;
      });
      setActiveIdx((a) => (to < 0 || to >= itemsRef.current.length ? a : to));
    },
    [activeIdx],
  );

  const reset = useCallback(() => {
    itemsRef.current.forEach(revoke);
    itemsRef.current.forEach((it) => cancelUploadAhead(it.id));
    setItems([]);
    setActiveIdx(0);
    setErr(null);
  }, []);

  const active = items[Math.min(activeIdx, Math.max(0, items.length - 1))];

  return { items, active, activeIdx, setActiveIdx, err, setErr, accept, remove, applyEdit, move, reset };
}

export interface PublishResult {
  postId: string | null;
  storyId: string | null;
  link: string;
  /** "Post + story": why the story half was skipped (the post went out). */
  storySkipped?: string | null;
}

/**
 * Upload every item (cover first) and publish. Video items also get a
 * first-frame poster so the feed/reels always have a cover.
 *
 * Throws `Error` with a user-safe message on any failure — callers surface it
 * directly.
 */
export async function publishComposition({
  items,
  caption,
  destination,
  soundId,
  keepOriginalAudio,
  audience,
  mature,
  onProgress,
}: {
  items: AlbumItem[];
  caption: string;
  destination: Destination;
  /** Feature 15 Part 7 — the sound picked for this Reel, if any. */
  soundId?: string | null;
  /** 0314: with a sound, keep the video's own audio under it (mixed) — omitted/false: the sound replaces it */
  keepOriginalAudio?: boolean;
  /** 0313: a story's audience — omitted = the member's saved default (Settings → Stories). */
  audience?: "everyone" | "close_friends";
  /** Mature: covered for anyone who hasn't turned mature posts on; never sent to stories (app/api/stories). */
  mature?: boolean;
  onProgress?: (text: string) => void;
}): Promise<PublishResult> {
  if (items.length === 0) throw new Error("Pick something to share first.");

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Please sign in.");

  const uploaded: {
    url: string;
    kind: "image" | "video";
    thumbnailUrl: string | null;
    width: number | null;
    height: number | null;
  }[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    const label = items.length > 1 ? `Uploading ${i + 1} of ${items.length}…` : "Uploading…";
    onProgress?.(label);

    /*
      ── The head start (owner, 2026-09-13) ─────────────────────────────────
      A video began uploading when it was picked (upload-ahead.ts). If that
      job is still running, wait for it and show its real progress; if it is
      done, this costs nothing; if it failed for any reason, fall through to
      the upload below exactly as before.
    */
    const ahead = it.kind === "video" ? getUploadAhead(it.id) : undefined;
    if (ahead && ahead.status !== "failed") {
      try {
        const tick = setInterval(() => {
          const pct = Math.round(ahead.progress * 100);
          onProgress?.(pct >= 100 ? "Finishing upload…" : `${label.replace("…", "")} ${pct}%`);
        }, 250);
        let done: Awaited<typeof ahead.result>;
        try {
          done = await ahead.result;
        } finally {
          clearInterval(tick);
        }
        releaseUploadAhead(it.id);
        uploaded.push({ url: done.url, kind: it.kind, thumbnailUrl: done.thumbnailUrl, width: done.width, height: done.height });
        continue;
      } catch {
        // The early upload did not make it — upload now, the old way.
        releaseUploadAhead(it.id);
      }
    }

    const ext = (it.file.name.split(".").pop() || (it.kind === "video" ? "mp4" : "jpg"))
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");

    let posterBlob: Blob | null = null;
    let width: number | null = null;
    let height: number | null = null;
    // 🔴 Owner, 2026-08-17: "it still glitches and show a wrong size... whenever
    // i enter" — neither path here ever captured the file's real dimensions, so
    // every native upload published with none and the feed fell back to a
    // generic aspect-ratio guess on every single post. Video's read is free —
    // `captureVideoPoster` already loads the file into a `<video>` element to
    // grab the poster frame, so it returns the SAME element's `videoWidth`/
    // `videoHeight` alongside the blob, no separate pass needed.
    if (it.kind === "video") {
      const captured = await captureVideoPoster(it.file).catch(() => ({ blob: null, width: null, height: null }));
      posterBlob = captured.blob;
      width = captured.width;
      height = captured.height;
    } else {
      const size = await readImageSize(it.file).catch(() => null);
      width = size?.w ?? null;
      height = size?.h ?? null;
    }

    // The poster is small; it uploads BESIDE the media, not after it.
    // One retry: a cover that fails to upload is a post with no cover for good (2026-10-06).
    const putPoster = (b: Blob) => uploadPostMedia({ data: b, kind: "image", ext: "jpg", contentType: "image/jpeg" });
    const posterUpload: Promise<string | null> = posterBlob
      ? putPoster(posterBlob).catch(() => putPoster(posterBlob!).catch(() => null))
      : Promise.resolve(null);
    let mediaUrl: string;
    try {
      mediaUrl = await uploadPostMedia({
        data: it.file,
        kind: it.kind,
        ext,
        contentType: it.file.type || (it.kind === "video" ? "video/mp4" : "image/jpeg"),
      });
    } catch (e) {
      reportUploadFailure(`compose-${destination}`, e, it.file);
      throw new Error(
        e instanceof Error ? e.message : `Upload failed on item ${i + 1}. Try a smaller file.`,
      );
    }
    const thumbnailUrl = await posterUpload;
    uploaded.push({ url: mediaUrl, kind: it.kind, thumbnailUrl, width, height });
  }

  onProgress?.("Publishing…");
  const cover = uploaded[0]!;
  // the publish itself: a dropped connection here says so (and is reported), never Safari's bare "Load failed"
  const res = await fetch("/api/stories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mediaUrl: cover.url,
      mediaKind: cover.kind,
      caption: caption.trim() || undefined,
      thumbnailUrl: cover.kind === "image" ? cover.url : (cover.thumbnailUrl ?? undefined),
      destination,
      mediaWidth: cover.width,
      mediaHeight: cover.height,
      ...(soundId ? { soundId } : {}),
      ...(soundId && keepOriginalAudio ? { keepOriginalAudio: true } : {}),
      ...(audience ? { audience } : {}),
      ...(mature ? { mature: true } : {}),
      ...(uploaded.length > 1
        ? {
            media: uploaded.map((u) => ({
              url: u.url,
              kind: u.kind,
              thumbnailUrl: u.thumbnailUrl,
              width: u.width,
              height: u.height,
            })),
          }
        : {}),
    }),
  }).catch((e: unknown) => {
    reportUploadFailure(`publish-${destination}`, e);
    throw new Error("Couldn't reach Frenzsave to publish. Check your connection and try again.");
  });

  let json: { error?: string; postId?: string | null; storyId?: string | null; storySkipped?: string | null };
  try {
    json = await res.json();
  } catch {
    throw new Error("Couldn't publish.");
  }
  if (!res.ok) throw new Error(json.error ?? "Couldn't publish.");

  const postId = json.postId ?? null;
  // the Home feed opens with this post on top (lib/social/just-published.ts)
  if (postId) markJustPublished(postId);
  return {
    postId,
    storyId: json.storyId ?? null,
    storySkipped: json.storySkipped ?? null,
    link: postId ? `${window.location.origin}/p/${postId}` : `${window.location.origin}/home`,
  };
}

/**
 * Body-scroll lock for a create surface. Each create route is a real page, but
 * it paints as a full-screen `fixed` layer over the still-scrollable (app)
 * shell behind it — without this, flicking the composer's edges scrolls the
 * feed underneath.
 *
 * Follows the app-wide convention exactly: `overflowY` only, never the
 * `overflow` shorthand (which would also reset the `overflow-x: clip` that
 * keeps the sticky sidebar working). See lib/dom/scroll-lock.ts.
 */
export function useComposerScrollLock() {
  useEffect(() => {
    const prev = document.body.style.overflowY;
    document.body.style.overflowY = "hidden";
    return () => {
      document.body.style.overflowY = prev;
    };
  }, []);
}

/** Caption draft persistence, scoped per surface so a Reel caption never
 *  bleeds into a Post. (The selected File objects themselves can't survive a
 *  remount via localStorage — losing typed text is the recoverable half.) */
export function useCaptionDraft(key: string) {
  const storageKey = `frenz:create-draft:${key}`;
  const [caption, setCaption] = useState("");

  // Read after mount, never during render — these surfaces are server-rendered
  // routes now, so touching localStorage in a useState initializer would be a
  // hydration mismatch (server has no storage).
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setCaption(saved);
    } catch {
      /* storage unavailable — draft just won't restore */
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      if (caption.trim()) localStorage.setItem(storageKey, caption);
      else localStorage.removeItem(storageKey);
    } catch {
      /* storage unavailable/full — draft just won't persist */
    }
  }, [caption, storageKey]);

  const clearDraft = useCallback(() => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  return { caption, setCaption, clearDraft };
}
