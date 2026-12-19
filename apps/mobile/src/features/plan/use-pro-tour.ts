/**
 * Opens the Pro / Business tour (src/app/pro-welcome.tsx) once per paid plan — when the app opens, and each time it
 * comes back to the front (a member who just subscribed in the browser comes back to the app to their welcome).
 * The plan is the server's (/api/v1/app/me), never a link's. Fails open: no answer, no tour, nothing else affected.
 */
import { useRouter, type Href } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { getApi } from "@/lib/api";

import { shouldShowTour } from "./pro-tour";
import { tourShownFor } from "./tour-seen";

export function useProTourTrigger(member: string | null) {
  const router = useRouter();
  useEffect(() => {
    if (!member) return;
    let busy = false;
    let alive = true;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const me = await getApi().me();
        if (!alive || me.userId !== member) return;
        if (shouldShowTour(me.plan, await tourShownFor(member)) && alive) router.push(`/pro-welcome?plan=${me.plan}` as Href);
      } catch {
        /* fail open */
      } finally {
        busy = false;
      }
    };
    void check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void check();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [member, router]);
}
