"use client";

import { ChevronDown, Loader2, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import type { Subscriber } from "@/lib/monetization/stats";
import { cn } from "@/lib/utils";

import { subscriberView } from "./subscriber-view";

type Plan = "free" | "pro" | "business";

export function PlanManager({ subscribers }: { subscribers: Subscriber[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [plan, setPlan] = useState<Plan>("pro");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const setUserPlan = async (targetEmail: string, targetPlan: Plan, key: string) => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, plan: targetPlan }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg({ ok: false, text: json.error ?? "Failed." });
        return;
      }
      setMsg({
        ok: true,
        text:
          targetPlan === "free"
            ? `Removed ${targetEmail} from paid plan.`
            : `Set ${targetEmail} to ${targetPlan} until ${json.periodEnd ? new Date(json.periodEnd).toLocaleDateString() : "next month"}${json.renewsByCard ? " — renews on their card" : ""}.`,
      });
      setEmail("");
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim()) void setUserPlan(email.trim(), plan, "form");
  };

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-4">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-[15px]">
        <UserPlus className="h-4 w-4 text-primary" /> Members &amp; plans
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Grant or remove Pro/Business by email. A grant lasts one month; if the member has a Paystack card subscription,
        their card renews it as usual, otherwise it ends after the month.
      </p>

      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="user@email.com"
          className="h-10 min-w-0 flex-1 rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary"
        />
        <select
          value={plan}
          onChange={(e) => setPlan(e.target.value as Plan)}
          className="h-10 rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border"
        >
          <option value="pro">Pro</option>
          <option value="business">Business</option>
          <option value="free">Free (remove)</option>
        </select>
        <button
          type="submit"
          disabled={busy === "form"}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy === "form" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
        </button>
      </form>

      {msg ? (
        <p className={cn("mt-3 text-sm", msg.ok ? "text-green-500" : "text-red-400")}>{msg.text}</p>
      ) : null}

      <div className="mt-5 border-t border-border/60 pt-4">
        <p className="mb-2 text-xs font-medium text-muted-foreground">
          Active subscribers ({subscribers.length})
        </p>
        {subscribers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No paid members yet.</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {subscribers.map((s) => {
              const v = subscriberView(s);
              const expanded = open === s.email;
              return (
                <li key={s.email} className="py-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setOpen(expanded ? null : s.email)}
                      aria-expanded={expanded}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate">{s.email}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                        <span>Since {v.started}</span>
                        <span aria-hidden>·</span>
                        <span>{v.daysLeft === null ? v.ends : `${v.renewal === "Renews on card" ? "Renews" : "Ends"} ${v.ends}`}</span>
                        {v.warning ? <span className="font-medium text-amber-500">{v.warning}</span> : null}
                        <ChevronDown className={cn("h-3 w-3 transition", expanded && "rotate-180")} />
                      </span>
                    </button>
                    <span className="flex shrink-0 items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase",
                          s.plan === "business" ? "bg-primary/15 text-primary" : "bg-secondary text-muted-foreground",
                        )}
                      >
                        {s.plan}
                      </span>
                      <span className="text-[10px] text-muted-foreground">{s.provider}</span>
                      <button
                        type="button"
                        onClick={() => setUserPlan(s.email, "free", s.email)}
                        disabled={busy === s.email}
                        aria-label={`Remove ${s.email}`}
                        title="Remove from plan"
                        className="rounded-lg p-1 text-muted-foreground transition hover:bg-secondary hover:text-red-400"
                      >
                        {busy === s.email ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                      </button>
                    </span>
                  </div>
                  {expanded ? (
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl bg-secondary/50 p-3 text-xs">
                      {s.name || s.username ? (
                        <>
                          <dt className="text-muted-foreground">Member</dt>
                          <dd>{[s.name, s.username ? `@${s.username}` : null].filter(Boolean).join(" · ")}</dd>
                        </>
                      ) : null}
                      <dt className="text-muted-foreground">Plan</dt>
                      <dd className="capitalize">{`${s.plan} · ${s.status}`}</dd>
                      <dt className="text-muted-foreground">Paid through</dt>
                      <dd>{s.provider}</dd>
                      <dt className="text-muted-foreground">Subscribed</dt>
                      <dd>{v.started}</dd>
                      <dt className="text-muted-foreground">Expires</dt>
                      <dd>{v.ends}</dd>
                      <dt className="text-muted-foreground">After that</dt>
                      <dd>{v.renewal}</dd>
                      {v.daysLeft !== null ? (
                        <>
                          <dt className="text-muted-foreground">Days left</dt>
                          <dd>{v.daysLeft < 0 ? "Past its end date" : String(v.daysLeft)}</dd>
                        </>
                      ) : null}
                      {v.price ? (
                        <>
                          <dt className="text-muted-foreground">Price</dt>
                          <dd>{v.price}</dd>
                        </>
                      ) : null}
                      {v.renewals ? (
                        <>
                          <dt className="text-muted-foreground">Renewals</dt>
                          <dd>{v.renewals}</dd>
                        </>
                      ) : null}
                      {v.lastChange ? (
                        <>
                          <dt className="text-muted-foreground">Last change</dt>
                          <dd>{v.lastChange}</dd>
                        </>
                      ) : null}
                    </dl>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
