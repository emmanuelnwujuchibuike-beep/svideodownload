import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { readBatchItemCaps, type BatchItemCaps } from "./batch-items";

export * from "./batch-items";

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
let cache: { at: number; value: BatchItemCaps } | null = null;

/** settings.batch_items (60 s cache). Absent or unreadable = the defaults (Free 20, Pro / Business unlimited). */
export async function getBatchItemCaps(): Promise<BatchItemCaps> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  if (!hasSupabase) return readBatchItemCaps(null);
  try {
    const { data } = await createAdminClient().from("settings").select("value").eq("key", "batch_items").maybeSingle();
    const value = readBatchItemCaps(data?.value ?? null);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return readBatchItemCaps(null);
  }
}

export async function saveBatchItemCaps(value: BatchItemCaps, actorId: string): Promise<void> {
  const db = createAdminClient();
  const { data: before } = await db.from("settings").select("value").eq("key", "batch_items").maybeSingle();
  const { error } = await db.from("settings").upsert({ key: "batch_items", value }, { onConflict: "key" });
  if (error) throw new Error("save failed");
  cache = null;
  void db
    .from("config_audit_log")
    .insert({ actor_id: actorId, surface: "batch_items", target_id: "batch_items", action: "update", before: before?.value ?? null, after: value })
    .then(
      () => undefined,
      () => undefined,
    );
}
