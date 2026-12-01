"use client";

import { Layers } from "lucide-react";
import { useEffect, useState } from "react";

import { FREE_BATCH_ITEMS_MAX, PAID_BATCH_ITEMS_MAX, type BatchItemCaps } from "@/lib/downloads/batch-items";

import { SaveBar, SettingsCard, SettingsTable } from "./ui/settings-kit";

/*
  Admin → Batch limits (owner 2026-12-01: "the 20 at once in a single download — I want to set the limit for free and pro
  and business"). The most items ONE download may take at once when a link has many photos or videos. Not Multi-Link
  (several links at once — Admin → Multi-Link limits). Empty Pro / Business = unlimited. Enforced on the server too.
*/
export function BatchItemsEditor({ initial }: { initial?: BatchItemCaps }) {
  const [caps, setCaps] = useState<BatchItemCaps | null>(initial ?? null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (initial) return;
    void fetch("/api/admin/batch-items", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<BatchItemCaps>) : null))
      .then((c) => (c ? setCaps(c) : setFailed(true)))
      .catch(() => setFailed(true));
  }, [initial]);

  if (failed) return <p className="text-sm text-muted-foreground">Couldn&apos;t load the batch limits. Try again in a moment.</p>;
  if (!caps) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const save = async () => {
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/admin/batch-items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(caps) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; caps?: BatchItemCaps } | null;
    setBusy(false);
    if (!res?.ok || !j?.ok || !j.caps) return setNote({ ok: false, text: j?.error ?? "Couldn't save. Nothing changed." });
    setCaps(j.caps);
    setNote({ ok: true, text: "Saved. In force within a minute." });
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        The most items one download can take at once, when a link has many photos or videos (a Story, a carousel, a slideshow). Several links at once is Multi-Link — its own tab.
      </p>
      <SettingsCard icon={<Layers />} title="Items per download" subtitle="Empty for Pro or Business = unlimited.">
        <SettingsTable
          labelHeader="Plan"
          columns={["Items at once"]}
          rows={[
            {
              label: "Free",
              hint: `Up to ${FREE_BATCH_ITEMS_MAX} (one ad covers the batch).`,
              cells: [{ value: caps.free, set: (v) => setCaps({ ...caps, free: v ?? 1 }), fallback: "20", max: FREE_BATCH_ITEMS_MAX, min: 1, optional: false }],
            },
            { label: "Pro", cells: [{ value: caps.pro, set: (v) => setCaps({ ...caps, pro: v }), fallback: "Unlimited", max: PAID_BATCH_ITEMS_MAX, min: 1, optional: true }] },
            { label: "Business", cells: [{ value: caps.business, set: (v) => setCaps({ ...caps, business: v }), fallback: "Unlimited", max: PAID_BATCH_ITEMS_MAX, min: 1, optional: true }] },
          ]}
        />
      </SettingsCard>
      <SaveBar busy={busy} onSave={() => void save()} label="Save batch limits" note={note} />
    </div>
  );
}
