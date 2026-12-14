"use client";

import { Check, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

import type { OrderStage } from "./api";

/** The four steps the member watches (owner spec Phase 6), the current one spinning. */
const STEPS: { stage: OrderStage; label: string }[] = [
  { stage: "confirming_payment", label: "Confirming payment" },
  { stage: "processing", label: "Processing purchase" },
  { stage: "securing_code", label: "Securing your digital code" },
  { stage: "delivered", label: "Code delivered" },
];
const ORDER: OrderStage[] = STEPS.map((s) => s.stage);

export function OrderProgress({ stage }: { stage: OrderStage }) {
  const at = Math.max(0, ORDER.indexOf(stage));
  return (
    <ol className="space-y-3" aria-live="polite">
      {STEPS.map((s, i) => {
        const done = i < at || stage === "delivered";
        const current = i === at && stage !== "delivered";
        return (
          <li key={s.stage} className="flex items-center gap-3">
            <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full", done ? "bg-emerald-500 text-white" : current ? "bg-frenz-violet/10 text-frenz-violet" : "bg-frenz-fill text-frenz-muted")}>
              {done ? <Check size={16} strokeWidth={3} aria-hidden /> : current ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
            </span>
            <span className={cn("text-[15px]", done || current ? "font-semibold text-frenz-ink" : "text-frenz-muted")}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
