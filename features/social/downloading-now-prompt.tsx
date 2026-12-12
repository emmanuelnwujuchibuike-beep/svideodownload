"use client";

import { Check, Loader2, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { haptic } from "@/lib/motion/haptics";
import { profilePath } from "@/lib/social/profile-url";
import { cn } from "@/lib/utils";

export interface DownloadingNowPerson {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * "Chat and meet others downloading on Frenz at the moment" (owner 2026-12-12) — the Blender picture of a boy and a
 * girl chatting on their phones (public/brand/chat-pair.webp, scripts/stickers3d/chatpair.py), and REAL members who
 * downloaded in the last few minutes, each with Add friend. Shown by downloading-now-mount.tsx (10 s after a download,
 * 3 a day, 5 a week). Portaled: a fixed sheet inside blurred chrome would be pinned to it.
 */
export function DownloadingNowPrompt({ people, onClose }: { people: DownloadingNowPerson[]; onClose: () => void }) {
  const [state, setState] = useState<Record<string, "sending" | "sent" | "error">>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const add = async (id: string) => {
    haptic("selection");
    setState((s) => ({ ...s, [id]: "sending" }));
    const res = await fetch(`/api/friends/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "request", source: "suggestion" }) }).catch(() => null);
    setState((s) => ({ ...s, [id]: res?.ok ? "sent" : "error" }));
    if (res?.ok) haptic("medium");
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="dl-now-title">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative w-full max-w-md overflow-hidden rounded-t-3xl bg-background pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 grid size-9 place-items-center rounded-full bg-white/80 text-foreground backdrop-blur-sm hover:bg-white dark:bg-black/40">
          <X className="size-[18px]" aria-hidden />
        </button>
        {/* the boy and the girl chatting on their phones (Blender, 2026-12-12) */}
        <div className="bg-gradient-to-b from-[#EEF3FF] to-background px-4 pt-4 dark:from-[#1b1d2b]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed decorative render, loaded only when this opens */}
          <img src="/brand/chat-pair.webp" alt="" width={960} height={640} decoding="async" className="mx-auto h-auto w-full max-w-[340px]" />
        </div>
        <div className="px-5 pt-2">
          <h2 id="dl-now-title" className="text-center font-heading text-[21px] font-extrabold leading-tight tracking-[-0.3px]">
            Chat and meet others downloading on Frenz at the moment
          </h2>
          <ul className="mt-4 flex flex-col gap-2">
            {people.slice(0, 4).map((p) => {
              const st = state[p.id];
              return (
                <li key={p.id} className="flex items-center gap-3 rounded-2xl border border-border px-3 py-2.5">
                  <Link href={profilePath(p.handle)} prefetch={false} onClick={onClose} className="flex min-w-0 flex-1 items-center gap-3">
                    {p.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a member's avatar from their profile
                      <img src={p.avatarUrl} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#8b6cf6] to-[#5b3fd6] text-sm font-bold text-white">
                        {p.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-bold">{p.name}</span>
                      <span className="block truncate text-[12.5px] text-muted-foreground">@{p.handle} · downloading now</span>
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void add(p.id)}
                    disabled={st === "sending" || st === "sent"}
                    aria-label={st === "sent" ? `Friend request sent to ${p.name}` : `Add ${p.name} as a friend`}
                    className={cn(
                      "inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-bold transition active:scale-95",
                      st === "sent" ? "bg-muted text-muted-foreground" : "bg-foreground text-background",
                    )}
                  >
                    {st === "sending" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : st === "sent" ? <Check className="size-4" aria-hidden /> : <UserPlus className="size-4" aria-hidden />}
                    {st === "sent" ? "Requested" : st === "error" ? "Try again" : "Add friend"}
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={onClose} className="mt-3 w-full py-2 text-[14px] font-semibold text-muted-foreground">
            Not now
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
