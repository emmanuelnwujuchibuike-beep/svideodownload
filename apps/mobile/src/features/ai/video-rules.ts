/**
 * Frenz AI · Text to Video in the app — the website's choices (features/ai/video/text-to-video-workspace.tsx) and
 * how a job's status reads. Prices are never worked out here: the server quotes, and refuses a different one.
 */
import type { AiJob, AiJobStatus, AiQuoteAnswer } from "@frenzsave/sdk";

export const PROMPT_MAX = 2500;
export const DURATIONS = [3, 5, 8, 10, 15] as const;
export const ASPECTS = [
  { value: "9:16", label: "9:16" },
  { value: "16:9", label: "16:9" },
  { value: "1:1", label: "1:1" },
] as const;
export const RESOLUTIONS = ["720p", "1080p", "4k"] as const;

/** The iPhone app spends nothing on AI (App Store 3.1.1; the server enforces it, lib/ai/ios-rule.ts): there it makes the
 * complimentary video only — 3 seconds, 720p, no sound — and shows no price. */
export function freeOnly(os: string): boolean {
  return os === "ios";
}
/** Whether Generate may run: anywhere with a good quote; on iPhone only when this is the complimentary video. */
export function canGenerate(os: string, a: AiQuoteAnswer | null): boolean {
  if (!a?.ok) return false;
  return freeOnly(os) ? !!a.complimentary?.eligible : true;
}
/** The complimentary video's fixed settings (lib/ai/video/free-video.ts): the iPhone app is held to them. */
export const FREE_VIDEO = { seconds: "3", resolution: "720p", sound: false } as const;
export const IOS_FREE_LINE = "On iPhone, Frenz AI makes your complimentary video: 3 seconds at 720p.";

export type Phase = "running" | "done" | "failed";
const RUNNING: AiJobStatus[] = ["queued", "waiting", "acquiring", "processing", "finalizing"];
export function phaseOf(status: AiJobStatus): Phase {
  if (RUNNING.includes(status)) return "running";
  return status === "completed" ? "done" : "failed";
}

export function statusText(job: Pick<AiJob, "status" | "error">): string {
  switch (job.status) {
    case "queued":
    case "waiting":
    case "acquiring":
      return "Getting ready…";
    case "processing":
      return "Making your video…";
    case "finalizing":
      return "Almost done…";
    case "completed":
      return "Ready";
    case "expired":
      return "Expired";
    case "deleted":
      return "Deleted";
    case "cancelled":
      return "Cancelled";
    default:
      return job.error?.message ?? "This one didn't work.";
  }
}

/** How often to ask while a job runs: soon at first, then calmer (videos take minutes). */
export function pollDelay(elapsedMs: number): number {
  return elapsedMs < 60_000 ? 4000 : elapsedMs < 300_000 ? 8000 : 15_000;
}

/** The price line: the server's credits, "Free" for a complimentary video, or its reason. On iPhone no price is ever
 * shown — only whether this one is free. */
export function priceLine(a: AiQuoteAnswer | null, os = "android"): string | null {
  if (!a) return null;
  if (!a.ok) return a.capability?.reason ?? a.reason ?? "This can't be priced right now.";
  if (a.complimentary?.eligible) return "Free — your complimentary video";
  if (freeOnly(os)) return a.complimentary?.available === false ? "Your complimentary video has been used." : (a.complimentary?.blockedBy ?? "This one can't be made in the iPhone app.");
  if (a.quote.credits !== null) return `${a.quote.credits} credits · ${a.quote.billableSeconds}s · ${a.quote.resolution}`;
  return `${a.quote.billableSeconds}s · ${a.quote.resolution}`;
}
