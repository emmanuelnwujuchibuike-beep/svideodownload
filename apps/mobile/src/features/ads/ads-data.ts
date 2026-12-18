/**
 * The ad screens' reads and the picture upload, the website's way:
 *  - the menu: `rpc/ad_catalog` (0196) with the public key, like features/ads-platform/catalog-client.ts;
 *  - my campaigns: `ad_campaigns` under RLS (the member sees only their own), like the website's dashboard;
 *  - the picture: a signed upload target from the server, a PUT straight to private storage, then the server reads the
 *    real bytes and decides (`finalize`). The phone's own numbers are never trusted.
 */
import { FrenzsaveError, type AdUploadResult } from "@frenzsave/sdk";
import { createUploadTask, FileSystemUploadType } from "expo-file-system/legacy";

import { pickMedia, type PickedMedia } from "@/features/create/upload";
import { getApi } from "@/lib/api";
import { getSupabase } from "@/lib/supabase";

import { AD_IMAGE_TYPES, parseAdMenu, type AdMenu } from "./ad-spec";

export async function loadAdMenu(): Promise<AdMenu | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc("ad_catalog");
  return error ? null : parseAdMenu(data);
}

export interface MyCampaign {
  id: string;
  name: string;
  status: string;
  status_reason: string | null;
  version: number;
  start_at: string | null;
  end_at: string | null;
  total_amount_minor: number | null;
  currency: string | null;
  created_at: string;
  ad_placements: { name: string } | null;
  ad_creatives: { status: string; media_url: string | null; thumbnail_url: string | null; headline: string | null }[] | null;
}

const COLUMNS =
  "id, name, status, status_reason, version, start_at, end_at, total_amount_minor, currency, created_at, ad_placements(name), ad_creatives!ad_creatives_campaign_id_fkey(status, media_url, thumbnail_url, headline)";

/** Newest first, without cancelled ones or ones the member took off their list (0213; read without that filter before it ran). */
export async function loadMyCampaigns(): Promise<MyCampaign[] | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const page = async (skipHidden: boolean) => {
    let q = sb.from("ad_campaigns").select(COLUMNS).neq("status", "cancelled");
    if (skipHidden) q = q.is("advertiser_hidden_at", null);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(50);
    return error ? null : ((data ?? []) as unknown as MyCampaign[]);
  };
  return (await page(true)) ?? (await page(false));
}

/** One picture from the library. Null when the member cancels. */
export async function pickAdPicture(): Promise<PickedMedia | null> {
  const picked = await pickMedia({ source: "library", filter: "image", max: 1 });
  return picked?.[0] ?? null;
}

export class AdUploadRefused extends Error {
  constructor(readonly messages: string[]) {
    super(messages[0] ?? "That picture can't be used.");
  }
}

/**
 * Send the picture for a draft and get the server's verdict. A refusal carries the server's own words
 * (too small, wrong shape, too big…).
 */
export async function uploadAdPicture(campaignId: string, picture: PickedMedia, onProgress: (fraction: number) => void): Promise<AdUploadResult> {
  if (!AD_IMAGE_TYPES.includes(picture.mime)) throw new AdUploadRefused(["Use a JPEG, PNG, WebP or AVIF picture."]);
  const api = getApi();
  const ticket = await api.adUploadTicket({ campaignId, mediaType: "image", mimeType: picture.mime, sizeBytes: picture.sizeBytes });
  const task = createUploadTask(ticket.uploadUrl, picture.uri, { httpMethod: "PUT", uploadType: FileSystemUploadType.BINARY_CONTENT, headers: { "content-type": picture.mime, "x-upsert": "true" } }, (p) =>
    onProgress(p.totalBytesExpectedToSend > 0 ? p.totalBytesSent / p.totalBytesExpectedToSend : 0),
  );
  const res = await task.uploadAsync();
  if (!res || res.status < 200 || res.status >= 300) throw new AdUploadRefused(["The picture didn't finish sending. Try again."]);
  const verdict = await api.finalizeAdUpload(ticket.creativeId);
  if (!verdict.ok) throw new AdUploadRefused(verdict.messages.length ? verdict.messages : ["That picture can't be used."]);
  return verdict;
}

/** The server's plain words for a refusal, and its code (ad routes answer `{ error: code, message, facts }`). */
export function adError(e: unknown, fallback: string): { text: string; code: string | null; facts: Record<string, unknown> } {
  if (e instanceof AdUploadRefused) return { text: e.messages.join(" "), code: null, facts: {} };
  if (e instanceof FrenzsaveError) {
    const d = (e.details ?? {}) as { error?: unknown; facts?: unknown };
    return { text: e.message || fallback, code: typeof d.error === "string" ? d.error : null, facts: d.facts && typeof d.facts === "object" ? (d.facts as Record<string, unknown>) : {} };
  }
  return { text: fallback, code: null, facts: {} };
}
