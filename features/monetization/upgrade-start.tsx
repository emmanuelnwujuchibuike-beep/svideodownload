"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * Starts the plan's checkout the moment the page opens and goes straight to the provider's page (POST /api/checkout — the
 * same call the Upgrade button makes). Nothing to press: the visitor already said "upgrade" on the ad. If the checkout cannot
 * start, the reason is shown with a way on (pricing) and a retry, never a blank page. The server decides the rail and the price.
 */
export function UpgradeStart({ plan }: { plan: "pro" | "business" }) {
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (started.current && attempt === 0) return;
    started.current = true;
    let live = true;
    setError(null);
    void (async () => {
      try {
        const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }) });
        const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string; login?: boolean };
        if (!live) return;
        if (res.status === 401 && json.login) {
          window.location.href = `/login?signup=1&next=${encodeURIComponent("/account/upgrade")}`;
          return;
        }
        if (json.url) {
          window.location.href = json.url;
          return;
        }
        setError(json.error ?? "Couldn't start checkout.");
      } catch {
        if (live) setError("Network error. Please try again.");
      }
    })();
    return () => {
      live = false;
    };
  }, [plan, attempt]);

  return (
    <div className="mx-auto flex min-h-[60dvh] w-full max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      {error ? (
        <>
          <p role="alert" className="text-[15px] font-semibold">
            {error}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="inline-flex min-h-11 items-center rounded-full bg-foreground px-5 text-sm font-semibold text-background">
              Try again
            </button>
            <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-full bg-secondary px-5 text-sm font-semibold">
              See plans
            </Link>
          </div>
        </>
      ) : (
        <>
          <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" aria-hidden />
          <p role="status" className="text-[15px] font-semibold">
            Opening checkout…
          </p>
        </>
      )}
    </div>
  );
}
