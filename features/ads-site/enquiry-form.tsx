import { CheckCircle2 } from "lucide-react";

import { BUDGET_RANGES, BUSINESS_CATEGORIES, CAMPAIGN_DURATIONS } from "@/lib/ads-site/enquiry";
import { MAIN_SITE_URL } from "@/lib/ads-site/site";

/*
  The ad site's application (/apply) and enquiry (/contact) form — PLAIN MARKUP. The pages carry no React runtime
  (lib/subsites/html.ts), so sending is a few lines of inline script (lib/subsites/scripts.ts FORM_SCRIPT): it posts
  the fields as JSON to /api/ads-site/enquiry, shows the server's message under the field it names (`data-error-for`),
  and swaps the form for the thank-you (`data-sent`). The server validates again with the same schema
  (lib/ads-site/enquiry.ts); the honeypot and the fill-time check work as before.
*/

const FIELD = "mt-1.5 block w-full rounded-xl border border-frenz-line bg-background px-3.5 py-2.5 text-[15px] outline-none transition-colors focus:border-frenz-violet focus:ring-2 focus:ring-frenz-violet/20";
const LABEL = "block text-[14px] font-semibold";

function ErrorFor({ id }: { id: string }) {
  return <p id={`${id}-error`} data-error-for={id} role="alert" hidden className="mt-1.5 text-[13px] font-medium text-red-600" />;
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {hint ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{hint}</p> : null}
      {children}
      <ErrorFor id={id} />
    </div>
  );
}

function Select({ id, options }: { id: string; options: readonly string[] }) {
  return (
    <select id={id} name={id} required defaultValue="" className={FIELD} aria-describedby={`${id}-error`}>
      <option value="" disabled>
        Choose…
      </option>
      {options.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

export function EnquiryForm({ kind, placements = [] }: { kind: "application" | "contact"; placements?: readonly string[] }) {
  const application = kind === "application";
  return (
    <div>
      <form data-enquiry={kind} noValidate className="relative grid gap-5 rounded-[22px] border border-frenz-line p-6 sm:p-8">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="businessName" label="Business or brand name">
            <input id="businessName" name="businessName" required maxLength={120} autoComplete="organization" className={FIELD} aria-describedby="businessName-error" />
          </Field>
          <Field id="contactName" label="Your name">
            <input id="contactName" name="contactName" required maxLength={120} autoComplete="name" className={FIELD} aria-describedby="contactName-error" />
          </Field>
          <Field id="email" label="Work email">
            <input id="email" name="email" type="email" required maxLength={254} autoComplete="email" className={FIELD} aria-describedby="email-error" />
          </Field>
          <Field id="website" label="Website" hint="Optional">
            <input id="website" name="website" inputMode="url" maxLength={300} placeholder="example.com" autoComplete="url" className={FIELD} aria-describedby="website-error" />
          </Field>
        </div>

        {application ? (
          <>
            <div className="grid gap-5 sm:grid-cols-3">
              <Field id="category" label="Business category">
                <Select id="category" options={BUSINESS_CATEGORIES} />
              </Field>
              <Field id="budget" label="Total budget (USD)">
                <Select id="budget" options={BUDGET_RANGES} />
              </Field>
              <Field id="duration" label="Campaign duration">
                <Select id="duration" options={CAMPAIGN_DURATIONS} />
              </Field>
            </div>
            <Field id="countries" label="Target countries or cities" hint="Optional — leave empty for everywhere">
              <input id="countries" name="countries" maxLength={300} placeholder="e.g. Nigeria, Ghana, London" className={FIELD} aria-describedby="countries-error" />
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

        <Field id="message" label={application ? "Your campaign" : "Message"} hint={application ? "What you are promoting, your goal, your creative (image or video) and any dates" : undefined}>
          <textarea id="message" name="message" required rows={application ? 6 : 5} maxLength={4000} className={FIELD} aria-describedby="message-error" />
        </Field>

        {/* the honeypot: hidden from people and screen readers; a script that fills every field fills it */}
        <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="company_url">Leave this empty</label>
          <input id="company_url" name="company_url" tabIndex={-1} autoComplete="off" />
        </div>

        <div>
          <label className="flex items-start gap-3 text-[14px] leading-relaxed">
            <input type="checkbox" name="consent" required className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--frenz-violet))]" aria-describedby="consent-error" />
            <span>
              I agree that Frenzsave may store these details and contact me about advertising. They are used only for that — see the{" "}
              <a href={`${MAIN_SITE_URL}/privacy`} className="font-semibold text-frenz-violet underline-offset-2 hover:underline">
                privacy policy
              </a>
              .
            </span>
          </label>
          <ErrorFor id="consent" />
        </div>

        <p data-error-for="" role="alert" hidden className="rounded-xl bg-red-50 px-4 py-3 text-[14px] font-medium text-red-700" />

        <div>
          <button
            type="submit"
            data-label={application ? "Send application" : "Send message"}
            className="inline-flex min-h-[3rem] items-center justify-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {application ? "Send application" : "Send message"}
          </button>
        </div>
      </form>

      <div data-sent hidden role="status" className="rounded-[22px] border border-frenz-line p-8">
        <CheckCircle2 className="h-7 w-7 text-emerald-600" aria-hidden />
        <p className="mt-3 font-brand text-[1.5rem] font-bold tracking-[-0.03em]">{application ? "Application received" : "Message sent"}</p>
        <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-muted-foreground">
          Thank you. The Frenzsave Ads team reads every {application ? "application" : "message"} and replies by email.
        </p>
      </div>
    </div>
  );
}
