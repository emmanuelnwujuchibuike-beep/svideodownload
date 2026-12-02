"use client";

import { useSyncExternalStore } from "react";

import { adMaySound } from "@/lib/media/ad-sound-play";

/**
 * Ad sound, one choice for the session (owner, 2026-10-10: "let video ads play
 * their audio, but users should be able to mute the audio").
 *
 * A video ad tries to play WITH sound. Browsers (iOS above all) refuse sound
 * until the person has interacted with the page — then it plays muted and the
 * speaker button reads "Tap for sound". Muting one ad mutes them all for the
 * rest of the session; unmuting does the same. Nothing is stored past the tab.
 */
/*
  Owner, 2026-10-16: "no sound should play when is not turned on, all video ads stay mute in default, and no
  sounds should play in background". Sound starts OFF for every video ad. Before this it started on, so the
  moment a person had touched the page (which is when browsers allow audio) every ad played aloud — a History
  grid tile behind the viewer included. It turns on only when the person taps an ad's speaker, and stays
  their choice for the session.
*/
/*
  🔴 REVERSED 2026-11-01 (owner: "make video ad to play sound on default unless the device is on mute, users can mute
  manually, but history grid ads videos shouldn't play sounds"). Sound starts ON; muting one ad mutes them all for the
  session, as before. The History grid's tiles never play sound (self-ad-creative.tsx SILENT_PLACEMENTS), and an ad
  still only plays at least half on screen, never under a dialog or in the background. While an ad is audible the
  page's sound obeys the silent switch where Safari allows it (lib/media/ad-sound-play.ts).
*/
let soundOn = true;
const listeners = new Set<() => void>();

export function adSoundOn(): boolean {
  return soundOn;
}

export function setAdSound(on: boolean): void {
  soundOn = on;
  for (const l of listeners) l();
}

/**
 * Whether a video ad in this zone / placement plays with sound — and the un-mute that comes with it. Only the Download
 * complete moments may (lib/media/ad-sound-play.ts SOUND_ZONES); there a mute from an earlier ad is undone, so the ad is
 * un-muted BEFORE it plays (owner, 2026-12-01). Every other placement: false, silent.
 */
export function adSoundForZone(zone: string): boolean {
  if (!adMaySound(zone)) return false;
  if (!soundOn) setAdSound(true);
  return true;
}

export function useAdSound(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => soundOn,
    () => true,
  );
}
