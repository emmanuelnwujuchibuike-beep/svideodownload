"use client";

import { useCallback, useRef, useState } from "react";

import type { ApiError, VideoMetadata } from "@/types";
import { limitSheetRequired, markLimitReached } from "@/features/downloads/limit-state";
import { requestUpgradeSheet } from "@/lib/monetization/upgrade-event";
import { postMetadata } from "@/features/downloads/worker-direct";

type Status = "idle" | "fetching" | "ready" | "error";

interface State {
  status: Status;
  metadata: VideoMetadata | null;
  error: string | null;
}

const initialState: State = { status: "idle", metadata: null, error: null };

export function useDownloader() {
  const [state, setState] = useState<State>(initialState);
  const abortRef = useRef<AbortController | null>(null);
  const inflightUrl = useRef<string | null>(null);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    inflightUrl.current = null;
    setState(initialState);
  }, []);

  /*
    🔴 ONE FETCH PER LINK (owner 2026-10-12: "fetching a tiktok video still delays … check if it is
    fetching a lot in the background"). Measured on production: a pasted link auto-starts the fetch,
    then the Save tap started it AGAIN and aborted the first — but an abort only cancels the browser's
    side; the worker kept extracting the first one, so the same TikTok link was extracted twice on
    Railway. The same link while it is already in flight now joins that fetch instead.
  */
  const fetchMetadata = useCallback(async (url: string) => {
    if (inflightUrl.current === url && abortRef.current && !abortRef.current.signal.aborted) return;
    // at the free limit already (owner 2026-12-01): the limit sheet now — no fetch, no ad, no waiting
    if (limitSheetRequired()) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    inflightUrl.current = url;

    setState({ status: "fetching", metadata: null, error: null });
    try {
      const res = await postMetadata(url, controller.signal);
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        const err = json as ApiError & { period?: "day" | "week" };
        /*
          🔴 The server refused the preview: this free account (or this phone) is at its limit (owner 2026-12-19). The
          Upgrade to Pro sheet with its price, at once — no preview, no error card, no ad, no download.
        */
        if (err.code === "DOWNLOAD_LIMIT") {
          const period = err.period === "week" ? "week" : "day";
          markLimitReached(period);
          requestUpgradeSheet(period);
          setState(initialState);
          inflightUrl.current = null;
          return;
        }
        setState({ status: "error", metadata: null, error: err.error ?? "Failed to fetch." });
        inflightUrl.current = null;
        return;
      }
      setState({ status: "ready", metadata: json.data as VideoMetadata, error: null });
      inflightUrl.current = null;
    } catch {
      if (inflightUrl.current === url) inflightUrl.current = null;
      if (controller.signal.aborted) return;
      setState({
        status: "error",
        metadata: null,
        error: "Network error. Please check your connection.",
      });
    }
  }, []);

  return { ...state, fetchMetadata, reset };
}
