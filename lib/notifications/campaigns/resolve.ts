import "server-only";

import { CampaignInput, isCustom, toCampaignDef, type CampaignRow } from "@/lib/notifications/campaigns/custom";
import { CAMPAIGN_KEY_RE, type CampaignDef } from "@/lib/notifications/campaigns/registry";
import { defFor } from "@/lib/notifications/campaigns/store";
import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

/**
 * The campaign an admin request is about: `{ key }` (saved or built-in) or `{ campaign }` (the editor's unsaved form,
 * validated on the server exactly as a save would be). Shared by the estimate, the preview and the test send.
 */
export async function resolveCampaign(
  db: Db,
  body: Record<string, unknown>,
): Promise<{ ok: true; def: CampaignDef; image: { src: string; alt: string } | undefined } | { ok: false; status: number; error: string; issues?: unknown }> {
  if (typeof body.key === "string") {
    if (!CAMPAIGN_KEY_RE.test(body.key)) return { ok: false, status: 404, error: "No such campaign." };
    const r = await defFor(db, body.key);
    if (r.error) return { ok: false, status: 503, error: "The campaign could not be read." };
    if (!r.def) return { ok: false, status: 404, error: "No such campaign." };
    const row = r.row as CampaignRow | null;
    return { ok: true, def: r.def, image: row && isCustom(row.content) && row.content.email.image ? row.content.email.image : undefined };
  }
  const parsed = CampaignInput.safeParse(body.campaign);
  if (!parsed.success) return { ok: false, status: 400, error: "The campaign is not valid.", issues: parsed.error.flatten() };
  const { channels, localWindow: _w, ...rest } = parsed.data;
  const def = toCampaignDef({ key: "c_unsaved_preview", channels, content: { v: 1, custom: true, ...rest } });
  return def ? { ok: true, def, image: rest.email.image ?? undefined } : { ok: false, status: 400, error: "The campaign is not valid." };
}
