"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { MAX_ITEMS, type DraftFields } from "@/lib/compose/rules";

import { composeApi, ComposeApiError, type Draft } from "./compose-api";
import { ComposeUploader } from "./compose-upload";

/**
 * Create Post's state (owner brief 2026-11-06 §2.3, §5). One draft per composer session, made on the server the moment
 * the page opens (so uploads can start at once). Every change autosaves 800 ms later, to the server and to this phone
 * (localStorage), so a lost connection loses nothing. Reopening with a draft that holds something asks to continue it.
 */
const LOCAL_KEY = "frenz.compose.draft.v1";
const AUTOSAVE_MS = 800;

type SaveState = "idle" | "saving" | "saved" | "offline";
type Local = { clientDraftId: string; draftId: string | null; fields: DraftFields };

const readLocal = (): Local | null => {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as Local) : null;
  } catch {
    return null;
  }
};
const writeLocal = (v: Local | null) => {
  try {
    if (v) localStorage.setItem(LOCAL_KEY, JSON.stringify(v));
    else localStorage.removeItem(LOCAL_KEY);
  } catch {
    /* private mode: the server copy is the only one */
  }
};
const newClientId = () => `cd_${crypto.randomUUID().replace(/-/g, "")}`.slice(0, 40);

export function useCompose() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fields, setFields] = useState<DraftFields>({ audience: "public", aspectRatio: "4:5", allowComments: true, allowSaving: true, allowRemix: true });
  const [save, setSave] = useState<SaveState>("idle");
  const [resumable, setResumable] = useState<Draft | null>(null);
  const [opening, setOpening] = useState(true);
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const clientIdRef = useRef<string>("");
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const uploader = useMemo(() => new ComposeUploader(() => draftRef.current?.id ?? null), []);
  const up = useSyncExternalStore(uploader.subscribe, uploader.snapshot, uploader.snapshot);

  const start = useCallback(
    async (clientDraftId: string) => {
      clientIdRef.current = clientDraftId;
      const d = await composeApi.openDraft(clientDraftId);
      setDraft(d);
      setFields((f) => ({ ...f, ...d.fields }));
      uploader.adopt(d.media);
      writeLocal({ clientDraftId, draftId: d.id, fields: d.fields });
      // anything picked before the draft existed starts now
      uploader.resume();
      return d;
    },
    [uploader],
  );

  // open: continue a draft that holds something, or start fresh
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const latest = await composeApi.latestDraft().catch(() => null);
        if (!alive) return;
        if (latest) {
          setResumable(latest);
          setOpening(false);
          return;
        }
        const local = readLocal();
        await start(local?.clientDraftId ?? newClientId());
        if (local?.fields && Object.keys(local.fields).length) setFields((f) => ({ ...f, ...local.fields }));
      } catch {
        if (alive) setSave("offline");
      } finally {
        if (alive) setOpening(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [start]);

  const continueDraft = useCallback(async () => {
    const d = resumable;
    setResumable(null);
    if (d) await start(d.client_draft_id).catch(() => setSave("offline"));
  }, [resumable, start]);

  const startNew = useCallback(async () => {
    const d = resumable;
    setResumable(null);
    if (d) await composeApi.discard(d.id).catch(() => null);
    writeLocal(null);
    await start(newClientId()).catch(() => setSave("offline"));
  }, [resumable, start]);

  /** Change any field; saved 800 ms after the last change. */
  const update = useCallback((patch: DraftFields) => {
    dirty.current = true;
    setFields((f) => {
      const next = { ...f, ...patch };
      writeLocal({ clientDraftId: clientIdRef.current, draftId: draftRef.current?.id ?? null, fields: next });
      return next;
    });
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const flush = useCallback(async () => {
    const d = draftRef.current;
    if (!d || !dirty.current) return;
    dirty.current = false;
    try {
      await composeApi.saveFields(d.id, fieldsRef.current);
      setSave("saved");
    } catch (e) {
      dirty.current = true;
      setSave(e instanceof ComposeApiError && e.code === "network" ? "offline" : "idle");
    }
  }, []);

  // a page put away or closed saves what it has
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flush]);

  const addFiles = useCallback(async (files: File[]) => uploader.add(files, MAX_ITEMS - up.jobs.length), [uploader, up.jobs.length]);

  /** The tray's new order: shown at once, saved once every item has its server id. */
  const reorder = useCallback(
    async (localIds: string[]) => {
      uploader.reorder(localIds);
      const d = draftRef.current;
      const ids = uploader.snapshot().jobs.map((j) => j.mediaId);
      if (d && ids.every(Boolean)) await composeApi.reorder(d.id, ids as string[]).catch(() => null);
    },
    [uploader],
  );

  const publish = useCallback(async () => {
    const d = draftRef.current;
    if (!d) throw new ComposeApiError("not_ready", 0, "Still opening your draft.");
    if (timer.current) clearTimeout(timer.current);
    dirty.current = true;
    await flush();
    const r = await composeApi.publish(d.id);
    writeLocal(null);
    return r;
  }, [flush]);

  const discard = useCallback(async () => {
    const d = draftRef.current;
    writeLocal(null);
    if (d) await composeApi.discard(d.id).catch(() => null);
  }, []);

  const jobs = up.jobs;
  const uploading = jobs.filter((j) => j.status !== "done" && j.status !== "failed");
  const failed = jobs.filter((j) => j.status === "failed");
  const overall = jobs.length ? jobs.reduce((s, j) => s + j.progress * j.file.size, 0) / Math.max(1, jobs.reduce((s, j) => s + j.file.size, 0)) : 0;
  const hasContent = jobs.length > 0 || !!fields.caption?.trim() || !!fields.poll;

  return {
    draft, fields, update, save, opening, resumable, continueDraft, startNew,
    uploader, jobs, uploading, failed, overall, paused: up.paused, etaSeconds: up.etaSeconds,
    addFiles, reorder, publish, discard, flush, hasContent,
  };
}

export type Compose = ReturnType<typeof useCompose>;
