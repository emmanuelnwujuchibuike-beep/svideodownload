"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { saveSubSettings } from "@/features/sub/sub-settings-client";
import { cn } from "@/lib/utils";

const MAX = 1000;
const PLACEHOLDER = "Thanks for asking! Price: … · Quality: 4K AI film · You get: … · Access for: 30 days";

/**
 * Show the price, or set it "as inquiry" (0360, owner 2026-12-18). With inquiry, visitors see Inquire instead of a
 * price; tapping it opens your chat, where this auto message is posted in your name. The monthly price stays saved:
 * it still applies to anyone who subscribes.
 */
export function CreatorInquirySettings({ initialMode, initialMessage, onSaved }: { initialMode: "price" | "inquiry"; initialMessage: string | null; onSaved?: (mode: "price" | "inquiry", message: string | null) => void }) {
  const [mode, setMode] = useState(initialMode);
  const [message, setMessage] = useState(initialMessage ?? "");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setSaving(true);
    setNote(null);
    const text = message.trim() || null;
    const res = await saveSubSettings({ pricingMode: mode, inquiryMessage: text });
    setSaving(false);
    setNote(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: res.error ?? "Couldn't save that." });
    if (res.ok) onSaved?.(mode, text);
  };
  return (
    <div className="mt-4 border-t border-frenz-line pt-3.5">
      <p className="m-0 text-[13px] font-semibold text-frenz-muted">How visitors see your price</p>
      <div role="radiogroup" aria-label="How visitors see your price" className="mt-2 flex gap-2">
        {(["price", "inquiry"] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("h-10 flex-1 rounded-full text-[14px] font-bold", mode === m ? "bg-frenz-ink text-frenz-page" : "bg-frenz-fill text-frenz-ink")}>
            {m === "price" ? "Show price" : "Inquiry"}
          </button>
        ))}
      </div>
      {mode === "inquiry" ? (
        <>
          <label htmlFor="inquiry-message" className="mt-3 block text-[13px] font-semibold text-frenz-muted">
            Auto message: price, quality, benefits and periods
          </label>
          <textarea id="inquiry-message" value={message} maxLength={MAX} rows={4} placeholder={PLACEHOLDER} onChange={(e) => setMessage(e.target.value)} className="mt-1.5 w-full rounded-xl border-0 bg-frenz-fill p-3 text-[15px] text-frenz-ink outline-none focus:ring-2 focus:ring-frenz-violet/40" />
          <p className="m-0 text-right text-[11.5px] text-frenz-muted">
            {message.length}/{MAX}
          </p>
        </>
      ) : null}
      <button type="button" onClick={() => void save()} disabled={saving || (mode === "inquiry" && !message.trim())} aria-busy={saving} className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-frenz-violet text-[14px] font-bold text-white disabled:opacity-50">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {saving ? "Saving…" : "Save"}
      </button>
      {note ? <p role={note.ok ? "status" : "alert"} className={cn("m-0 mt-1.5 text-[12.5px]", note.ok ? "text-frenz-muted" : "text-destructive")}>{note.text}</p> : null}
    </div>
  );
}
