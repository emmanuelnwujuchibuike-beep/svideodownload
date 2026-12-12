"use client";

import { useEffect } from "react";

import { SAVED_EVENT, useRefreshAfterSave } from "./use-refresh-after-save";

/** Clears the cached pages after any Account setting is saved (announceSaved). Renders nothing; listens only here. */
export function SavedRefresher() {
  const refresh = useRefreshAfterSave();
  useEffect(() => {
    window.addEventListener(SAVED_EVENT, refresh);
    return () => window.removeEventListener(SAVED_EVENT, refresh);
  }, [refresh]);
  return null;
}
