import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { fail, ok } from "@/lib/api/respond";
import { sealTimeCapsule } from "@/lib/social/time-capsules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/** POST /api/v1/app/time-capsules — seal a capsule from the app (Bearer); the website's rules (sealTimeCapsule). */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to seal a capsule.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return fail("bad_request", "Invalid request.");
  const r = await sealTimeCapsule(user.id, body);
  return r.ok ? ok({ sealed: true }) : fail(r.status === 400 ? "bad_request" : "internal", r.error);
}
