"use client";

import { Loader2, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { exPrimary } from "@/features/sub/ui";
import { cn } from "@/lib/utils";

/**
 * The offer card when a creator set their Exclusive price "as inquiry" (0360, owner 2026-12-18). No price is shown:
 * Inquire opens the 1:1 chat, where the creator's own auto message (price, quality, benefits, periods) answers.
 */
export function InquireCard({ creatorId, creatorName, signedIn, returnPath }: { creatorId: string; creatorName: string; signedIn: boolean; returnPath: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inquire = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sub/inquire", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creatorId }) });
      const j = (await res.json().catch(() => null)) as { conversationId?: string; error?: string } | null;
      if (!res.ok || !j?.conversationId) throw new Error(j?.error || "Couldn't send your inquiry. Try again.");
      router.push(`/messages/${j.conversationId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send your inquiry. Try again.");
      setBusy(false);
    }
  };
  return (
    <section id="sub-offer" aria-label={`Inquire about ${creatorName}'s Exclusive`} className="frenz-ui mb-4 rounded-[24px] border border-frenz-line bg-frenz-card p-4 text-frenz-ink shadow-frenz-card">
      <div className="flex items-center gap-2.5">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-frenz-violet/10 text-frenz-violet">
          <MessageCircle className="h-5 w-5" />
        </span>
        <div className="flex min-w-0 flex-col">
          <h2 className="m-0 font-heading text-lg font-bold">Price on inquiry</h2>
          <p className="m-0 text-[13px] text-frenz-muted">Specially made content from {creatorName}. Ask for the price, quality, benefits and periods.</p>
        </div>
      </div>
      {error ? <p role="alert" className="mt-3 text-[13px] text-destructive">{error}</p> : null}
      <div className="mt-4">
        {signedIn ? (
          <button type="button" onClick={() => void inquire()} disabled={busy} className={cn(exPrimary, "w-full")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Inquire
          </button>
        ) : (
          <Link href={`/login?next=${encodeURIComponent(returnPath)}`} className={cn(exPrimary, "w-full")}>
            Sign in to inquire
          </Link>
        )}
      </div>
    </section>
  );
}
