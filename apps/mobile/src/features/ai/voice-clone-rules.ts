/**
 * Frenz AI · Voice clone in the app — the website's tool (app/(marketing)/ai/voice-cloning): a name, recordings of the
 * voice, the member's consent, then create → upload → start. Pure rules here. On iPhone nothing is spent: only the
 * month's free voice can be made, and no price is shown (the server's iPhone rule refuses anything else too).
 */
import type { VoiceCloneConfigView } from "@frenzsave/sdk";

import { freeOnly } from "./video-rules";

export type Sample = { uri: string; name: string; mime: string; size: number };

export const IOS_VOICE_LINE = "On iPhone, Frenz AI makes your free voice each month only.";
export const CONSENT_LINE = "This is my own voice, or I have the speaker's clear permission to clone it.";

export function canClone(os: string, cfg: VoiceCloneConfigView | null): boolean {
  if (!cfg?.available || !cfg.config.enabled) return false;
  if (cfg.slots.total > 0 && cfg.slots.used >= cfg.slots.total) return false;
  return freeOnly(os) ? cfg.quote.totalCents === 0 && cfg.free.remaining > 0 : true;
}

/** The line under Create: the free voice, the price (never on iPhone), or why not. */
export function voiceCloneLine(cfg: VoiceCloneConfigView | null, os: string): string | null {
  if (!cfg) return null;
  if (!cfg.available) return cfg.unavailableReason ?? "Voice cloning isn't available right now.";
  if (cfg.slots.total > 0 && cfg.slots.used >= cfg.slots.total) return `You have ${cfg.slots.total} voices, the most you can keep. Delete one on the website to make another.`.replace(" on the website", freeOnly(os) ? "" : " on the website");
  if (cfg.free.remaining > 0 && cfg.quote.totalCents === 0) return "Free — your voice this month";
  if (freeOnly(os)) return "Your free voice this month has been used.";
  return cfg.config.priceLine;
}

/** What's wrong with the recordings, before anything is sent. */
export function sampleProblem(samples: Sample[], cfg: VoiceCloneConfigView | null): string | null {
  if (!cfg) return null;
  const { minimum, maximum, maximumBytes } = cfg.config.samples;
  if (samples.length < minimum) return minimum === 1 ? "Add a recording of the voice." : `Add at least ${minimum} recordings of the voice.`;
  if (samples.length > maximum) return `Use up to ${maximum} recordings.`;
  if (samples.some((s) => s.size > maximumBytes)) return `Each recording must be under ${Math.floor(maximumBytes / 1_048_576)} MB.`;
  return null;
}
