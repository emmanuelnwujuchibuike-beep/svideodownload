import { useState } from "react";

/**
 * Pull to refresh that shows the spinner only for a pull. The screens also re-read on their own (the app coming back
 * to the front, after a pin or a send); passing that straight to RefreshControl's `refreshing` makes iOS open the
 * spinner itself and push the whole page far down (owner's screenshot, 2026-12-18). Here the spinner is on only
 * while a pull the person made is still loading.
 */
export function usePullRefresh(busy: boolean, run: () => void): { refreshing: boolean; onRefresh(): void } {
  const [pulled, setPulled] = useState(false);
  const [seenBusy, setSeenBusy] = useState(false);
  // Once the pull's load has started and finished, the pull is over (state adjusted while rendering, as React allows).
  if (pulled && busy && !seenBusy) setSeenBusy(true);
  if (pulled && !busy && seenBusy) {
    setPulled(false);
    setSeenBusy(false);
  }
  return {
    refreshing: pullSpinner(pulled, busy),
    onRefresh: () => {
      setPulled(true);
      setSeenBusy(false);
      run();
    },
  };
}

/** The spinner shows for a pull, never for a load the screen started itself. Pure, for tests. */
export function pullSpinner(pulled: boolean, busy: boolean): boolean {
  return pulled && busy;
}
