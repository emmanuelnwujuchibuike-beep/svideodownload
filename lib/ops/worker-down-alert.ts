import { alertEmailHtml, sendAdminAlertOnce, type AlertOutcome } from "@/lib/notify";
import { hasWorker, WORKER_SECRET, WORKER_URL } from "@/lib/worker";

/**
 * 🔴 THE DOWNLOAD SERVER (RAILWAY) IS DOWN — EMAIL THE ADMIN AT ONCE.
 *
 * Owner, 2026-12-13, after Railway crashed and nobody knew: "Let admin get an email instantly, immediately a download
 * (link) show fail to fetch caused by server (Railway) failure, so I can know immediately and fix it."
 *
 * The ordinary failed-download alert (lib/analytics/download-failure-alert.ts) is a push per failed link, with its
 * email removed on purpose (owner, 2026-09-20). This is a different alert, and it emails: not "a link could not be
 * saved" but "the server is not answering at all", which breaks every download at once.
 *
 * How a server failure is told apart from everything else:
 *  1. A request to the worker failed at the network (no answer), or answered a gateway error that is NOT our own JSON
 *     (Railway's "Application failed to respond" page, a 502/503/504 HTML page). A refusal the worker wrote itself
 *     (JSON: too large, rate limited, link not servable) is never an outage.
 *  2. Before any email, the site asks the worker's liveness door (`/api/health?live=1`, no database, no child process)
 *     with a short timeout. Only when THAT fails too is the email sent, so one member's bad network never emails the
 *     owner, and a worker that has already come back sends nothing.
 *
 * One email per 10 minutes while it stays down (the `admin_alerts` unique key is the lock, so concurrent requests on
 * many instances still send one). Nothing runs while downloads work: this is reached only from a failure.
 */

export const WORKER_DOWN_WINDOW_MS = 10 * 60_000;
const PROBE_TIMEOUT_MS = 4_000;
/** Per instance: a burst of failures probes the worker once, not once per failure. */
const PROBE_GAP_MS = 30_000;

/** The dedupe key of the 10-minute window `now` falls in. */
export function workerDownKey(now: number = Date.now()): string {
  return `worker-down:${Math.floor(now / WORKER_DOWN_WINDOW_MS)}`;
}

/**
 * A worker answer that means the SERVER failed, not the link: a gateway error (502/503/504, or Railway's 5xx page)
 * that is not one of our own JSON answers.
 */
export function looksLikeWorkerOutage(res: Pick<Response, "status" | "headers">): boolean {
  if (res.status < 500 || res.status === 501) return false;
  return !(res.headers.get("content-type") ?? "").includes("application/json");
}

export interface WorkerProbe {
  up: boolean;
  /** What the liveness door answered: "200", "502", "timed out", "connection refused"… */
  answer: string;
}

/** Asks the worker's liveness door. Never throws. */
export async function probeWorker(fetchImpl?: typeof fetch): Promise<WorkerProbe> {
  if (!hasWorker && !fetchImpl) return { up: true, answer: "no worker configured" };
  try {
    const res = await (fetchImpl ?? fetch)(`${WORKER_URL}/api/health?live=1`, {
      headers: { "x-worker-secret": WORKER_SECRET },
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    try {
      await res.body?.cancel();
    } catch {
      /* already closed */
    }
    return { up: res.ok, answer: String(res.status) };
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    const msg = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : "no answer";
    return { up: false, answer: name === "TimeoutError" || name === "AbortError" ? `no answer in ${PROBE_TIMEOUT_MS / 1000} s` : msg.slice(0, 120) };
  }
}

export type OutageSource = "preview" | "download" | "browser preview" | "browser download";

const SOURCE_LABEL: Record<OutageSource, string> = {
  preview: "A link preview (the site asking the server)",
  download: "A download (the site asking the server)",
  "browser preview": "A link preview (a visitor's browser could not reach the server)",
  "browser download": "A download (a visitor's browser could not reach the server)",
};

let lastProbeAt = 0;

/** For tests: forget the per-instance probe gap. */
export function resetWorkerDownProbeGap(): void {
  lastProbeAt = 0;
}

export type OutageResult = AlertOutcome | "up" | "throttled" | "no-worker";

/**
 * A download or preview just failed in a way that looks like the server. Confirm with the liveness door, then email
 * the admin (once per 10 minutes). Never throws. Call it after the response (`after()`), never in the request's path.
 */
export async function reportWorkerOutage(
  where: { source: OutageSource; detail?: string | null },
  deps: { fetchImpl?: typeof fetch; send?: typeof sendAdminAlertOnce; now?: number } = {},
): Promise<OutageResult> {
  try {
    if (!hasWorker && !deps.fetchImpl) return "no-worker";
    const now = deps.now ?? Date.now();
    if (now - lastProbeAt < PROBE_GAP_MS) return "throttled";
    lastProbeAt = now;

    const probe = await probeWorker(deps.fetchImpl);
    if (probe.up) return "up";

    const when = new Date(now).toISOString().replace("T", " ").slice(0, 16) + " UTC";
    const html = alertEmailHtml({
      heading: "The download server is down",
      intro:
        "Downloads are failing because the download server on Railway is not answering. Every download and link preview fails until it is back.",
      rows: [
        { label: "Seen by", value: SOURCE_LABEL[where.source] },
        ...(where.detail ? [{ label: "What failed", value: escapeHtml(where.detail.slice(0, 160)) }] : []),
        { label: "Server check", value: escapeHtml(probe.answer) },
        { label: "Time", value: when },
      ],
      footnote: "Open Railway, the worker service, then Deployments and Redeploy (or read its logs). You get one email every 10 minutes while it stays down.",
    });
    return await (deps.send ?? sendAdminAlertOnce)(workerDownKey(now), "worker_down", "Frenzsave: the download server (Railway) is down", html);
  } catch {
    return "rejected";
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}
