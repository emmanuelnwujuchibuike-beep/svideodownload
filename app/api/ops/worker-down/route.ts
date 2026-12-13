import { after } from "next/server";

import { reportWorkerOutage } from "@/lib/ops/worker-down-alert";
import { clientId, trackLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A visitor's browser could not reach the download server (Railway) at all (owner, 2026-12-13: "Let admin get an
 * email instantly, immediately a download show fail to fetch caused by server (Railway) failure").
 *
 * The download goes straight from the browser to the worker (features/downloads/worker-direct.ts), so when Railway is
 * down this site never sees it fail; the browser says so here. Nothing the browser sends is trusted or put in the
 * email: the site asks the worker itself (lib/ops/worker-down-alert.ts) and emails only when the worker does not
 * answer, once per 10 minutes. A member's own bad network therefore never emails anyone.
 */
export async function POST(request: Request): Promise<Response> {
  const { success } = await trackLimiter.limit(`worker-down:${clientId(request.headers)}`);
  if (success) {
    let what = "";
    try {
      what = String(((await request.json()) as { what?: unknown }).what ?? "");
    } catch {
      /* a beacon with no body is still a report */
    }
    after(() => reportWorkerOutage({ source: what === "preview" ? "browser preview" : "browser download" }));
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
