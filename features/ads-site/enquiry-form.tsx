"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { BUDGET_RANGES, BUSINESS_CATEGORIES, CAMPAIGN_DURATIONS } from "@/lib/ads-site/enquiry";
import { MAIN_SITE_URL } from "@/lib/ads-site/site";

/*
  The ad site's one interactive piece: the managed-campaign application (/apply) and the business enquiry (/contact).
  Plain inputs, no form library. The server validates again with the same schema (lib/ads-site/enquiry.ts); this only
  sends, shows the server's answer next to the field it names, and thanks the sender.
*/

const FIELD = "mt-1.5 block w-full rounded-xl border border-frenz-line bg-background px-3.5 py-2.5 text-[15px] outline-none transition-colors focus:border-frenz-violet focus:ring-2 focus:ring-frenz-violet/20";
const LABEL = "block text-[14px] font-semibold";

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {hint ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{hint}</p> : null}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function EnquiryForm({ kind, placements = [] }: { kind: "application" | "contact"; placements?: readonly string[] }) {
  const startedAt = useRef(Date.now());
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<{ field: string | null; message: string } | null>(null);
  const application = kind === "application";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "sending") return;
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "");
    const body = {
      kind,
      businessName: s("businessName"),
      contactName: s("contactName"),
      email: s("email"),
      website: s("website") || undefined,
      company_url: s("company_url") || undefined,
      startedAt: startedAt.current,
      consent: f.get("consent") === "on",
      message: s("message"),
      ...(application ? { category: s("category"), budget: s("budget"), countries: s("countries") || undefined, placements: f.getAll("placements").map(String), duration: s("duration") } : {}),
    };
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/ads-site/enquiry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; field?: string | null };
      if (res.ok && json.ok) {
        setState("sent");
        return;
      }
      setError({ field: json.field ?? null, message: json.error ?? "We couldn't send that. Please try again." });
    } catch {
      setError({ field: null, message: "No connection. Check your internet and try again." });
    }
    setState("idle");
  }

  if (state === "sent") {
    return (
      <div role="status" className="rounded-[22px] border border-frenz-line p-8">
        <CheckCircle2 className="h-7 w-7 text-emerald-600" aria-hidden />
        <p className="mt-3 font-brand text-[1.5rem] font-bold tracking-[-0.03em]">{application ? "Application received" : "Message sent"}</p>
        <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-muted-foreground">
          Thank you. The Frenzsave Ads team reads every {application ? "application" : "message"} and replies by email.
        </p>
      </div>
    );
  }

  const err = (field: string) => (error?.field === field ? error.message : null);
  const describedBy = (field: string) => (error?.field === field ? `${field}-error` : undefined);

  return (
    <form onSubmit={submit} noValidate className="relative grid gap-5 rounded-[22px] border border-frenz-line p-6 sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="businessName" label="Business or brand name" error={err("businessName")}>
          <input id="businessName" name="businessName" required maxLength={120} autoComplete="organization" className={FIELD} aria-describedby={describedBy("businessName")} />
        </Field>
        <Field id="contactName" label="Your name" error={err("contactName")}>
          <input id="contactName" name="contactName" required maxLength={120} autoComplete="name" className={FIELD} aria-describedby={describedBy("contactName")} />
        </Field>
        <Field id="email" label="Work email" error={err("email")}>
          <input id="email" name="email" type="email" required maxLength={254} autoComplete="email" className={FIELD} aria-describedby={describedBy("email")} />
        </Field>
        <Field id="website" label="Website" hint="Optional" error={err("website")}>
          <input id="website" name="website" inputMode="url" maxLength={300} placeholder="example.com" autoComplete="url" className={FIELD} aria-describedby={describedBy("website")} />
        </Field>
      </div>

      {application ? (
        <>
          <div className="grid gap-5 sm:grid-cols-3">
            <Field id="category" label="Business category" error={err("category")}>
              <select id="category" name="category" required defaultValue="" className={FIELD} aria-describedby={describedBy("category")}>
                <option value="" disabled>
                  Choose…
                </option>
                {BUSINESS_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field id="budget" label="Total budget (USD)" error={err("budget")}>
              <select id="budget" name="budget" required defaultValue="" className={FIELD} aria-describedby={describedBy("budget")}>
                <option value="" disabled>
                  Choose…
                </option>
                {BUDGET_RANGES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field id="duration" label="Campaign duration" error={err("duration")}>
              <select id="duration" name="duration" required defaultValue="" className={FIELD} aria-describedby={describedBy("duration")}>
                <option value="" disabled>
                  Choose…
                </option>
                {CAMPAIGN_DURATIONS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field id="countries" label="Target countries or cities" hint="Optional — leave empty for everywhere" error={err("countries")}>
            <input id="countries" name="countries" maxLength={300} placeholder="e.g. Nigeria, Ghana, London" className={FIELD} aria-describedby={describedBy("countries")} />
          </Field>
          {placements.length ? (
            <fieldset>
              <legend className={LABEL}>Preferred placements</legend>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">Optional — choose any that interest you</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {placements.map((p) => (
                  <label key={p} className="inline-flex min-h-[2.5rem] cursor-pointer items-center gap-2 rounded-full border border-frenz-line px-3.5 text-[14px] has-[:checked]:border-frenz-violet has-[:checked]:bg-frenz-violet/5">
                    <input type="checkbox" name="placements" value={p} className="h-4 w-4 accent-[hsl(var(--frenz-violet))]" />
                    {p}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
        </>
      ) : null}

      <Field id="message" label={application ? "Your campaign" : "Message"} hint={application ? "What you are promoting, your goal, your creative (image or video) and any dates" : undefined} error={err("message")}>
        <textarea id="message" name="message" required rows={application ? 6 : 5} maxLength={4000} className={FIELD} aria-describedby={describedBy("message")} />
      </Field>

      {/* the honeypot: hidden from people and screen readers; a script that fills every field fills it */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="company_url">Leave this empty</label>
        <input id="company_url" name="company_url" tabIndex={-1} autoComplete="off" />
      </div>

      <div>
        <label className="flex items-start gap-3 text-[14px] leading-relaxed">
          <input type="checkbox" name="consent" required className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--frenz-violet))]" aria-describedby={describedBy("consent")} />
          <span>
            I agree that Frenzsave may store these details and contact me about advertising. They are used only for that — see the{" "}
            <a href={`${MAIN_SITE_URL}/privacy`} className="font-semibold text-frenz-violet underline-offset-2 hover:underline">
              privacy policy
            </a>
            .
          </span>
        </label>
        {err("consent") ? (
          <p id="consent-error" role="alert" className="mt-1.5 text-[13px] font-medium text-red-600 dark:text-red-400">
            {err("consent")}
          </p>
        ) : null}
      </div>

      {error && !error.field ? (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-[14px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {error.message}
        </p>
      ) : null}

      <div>
        <button
          type="submit"
          disabled={state === "sending"}
          className="inline-flex min-h-[3rem] items-center justify-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {state === "sending" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {application ? "Send application" : "Send message"}
        </button>
      </div>
    </form>
  );
}
