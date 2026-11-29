"use client";

import { Loader2, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Portal } from "@/components/ui/portal";

/**
 * Tap a profile's cover to see the WHOLE picture (owner, 2026-11-28: "users should be able to view profile pictures in
 * full and also cover, and remove their cover if they have any"). On the profile the cover is cut to a 210 px strip;
 * here it is shown uncut (`object-contain`) on black. The profile's OWNER also gets "Remove cover" — a second tap
 * confirms — which clears `banner_url` through the same PATCH /api/profile the Identity page saves with.
 *
 * The tap target is an invisible layer under the cover's own controls (they are rendered after it, so they stay on
 * top). The viewer is portalled to <body> and follows the body-scroll-lock convention (lib/dom/scroll-lock.ts), so the
 * profile's floating cover buttons step aside while it is open. No animation library: a CSS fade, nothing at rest.
 */
export function CoverViewer({ src, name, canRemove = false }: { src: string; name: string; canRemove?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflowY;
    document.body.style.overflowY = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflowY = prev;
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setConfirming(false);
    setError(null);
  };

  const remove = async () => {
    if (!confirming) return setConfirming(true);
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ banner_url: null }) });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(j?.error ?? "Couldn't remove the cover. Try again.");
        return;
      }
      close();
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`View ${name}'s cover photo`} className="absolute inset-0 cursor-zoom-in appearance-none bg-transparent p-0" />
      {open ? (
        <Portal>
          <div role="dialog" aria-modal="true" aria-label={`${name}'s cover photo`} onClick={close} className="fixed inset-0 z-[200] flex animate-in fade-in items-center justify-center bg-black/95 p-4 duration-200">
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="absolute right-4 top-[calc(1rem+var(--frenz-safe-top,0px))] flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${name}'s cover photo`} onClick={(e) => e.stopPropagation()} className="max-h-[80vh] max-w-[94vw] rounded-2xl object-contain shadow-2xl" />
            {canRemove ? (
              <div onClick={(e) => e.stopPropagation()} className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-4" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 6.5rem)" }}>
                {error ? <p className="text-xs font-medium text-rose-300">{error}</p> : null}
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={removing}
                  className={`flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60 ${confirming ? "bg-rose-600" : "bg-white/15 hover:bg-white/25"}`}
                >
                  {removing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  {removing ? "Removing…" : confirming ? "Tap again to remove your cover" : "Remove cover"}
                </button>
                {confirming && !removing ? (
                  <button type="button" onClick={() => setConfirming(false)} className="text-xs font-semibold text-white/70">
                    Cancel
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </Portal>
      ) : null}
    </>
  );
}
