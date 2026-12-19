import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { fail, ok } from "@/lib/api/respond";
import { writeJournalEntry } from "@/lib/social/journal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/** POST /api/v1/app/journal — a private journal entry from the app (Bearer); the website's rules (writeJournalEntry). */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to write in your journal.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return fail("bad_request", "Invalid request.");
  const r = await writeJournalEntry(user.id, body);
  return r.ok ? ok({ saved: true }) : fail(r.status === 400 ? "bad_request" : "internal", r.error);
}
