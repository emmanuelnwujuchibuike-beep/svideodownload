/**
 * The download worker's own address is never a second copy of the website (owner, 2026-12-05: "why do I see railway
 * worker URL on google search when I search for frenzsave ad").
 *
 * The worker (Railway) runs this same app image, so before this every page answered there too —
 * svideodownload-…up.railway.app/advertise/rules was indexed by Google as "Frenzsave Advertising Rules", and the new
 * worker served the home page with a 200 and a robots.txt that allowed everything. The canonical tag pointing at
 * frenzsave.com was not enough.
 *
 * On a worker host every page now moves permanently to the same address on frenzsave.com (so whatever Google indexed
 * folds into the real site), and robots.txt disallows everything. The worker's real job is untouched: every call the
 * site and the browser make to it is under /api/ (lib/worker.ts, features/downloads/worker-direct.ts), and Next's own
 * files under /_next/ pass too.
 *
 * Pure and edge-safe: the middleware imports it.
 */

export const MAIN_SITE = "https://frenzsave.com";

/** A Railway-generated address (`*.up.railway.app`) — the worker's, never the website's. */
export function isWorkerHost(host: string | null | undefined): boolean {
  const name = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  return name.endsWith(".up.railway.app");
}

export type WorkerHostRoute = { kind: "pass" } | { kind: "redirect"; to: string } | { kind: "robots"; body: string };

export const WORKER_ROBOTS = "User-agent: *\nDisallow: /\n";

export function routeWorkerHost(input: { host: string | null | undefined; path: string; search: string }): WorkerHostRoute {
  if (!isWorkerHost(input.host)) return { kind: "pass" };
  const { path } = input;
  if (path.startsWith("/api/") || path === "/api" || path.startsWith("/_next/")) return { kind: "pass" };
  if (path === "/robots.txt") return { kind: "robots", body: WORKER_ROBOTS };
  return { kind: "redirect", to: `${MAIN_SITE}${path}${input.search}` };
}
