import { z } from "zod";

/**
 * The ad site's two forms — a managed-campaign application (/apply) and a business enquiry (/contact) — validated the
 * same way in the browser and on the server. Pure: the test holds every rule, and the route stores only what passes.
 */

export const BUSINESS_CATEGORIES = [
  "Retail and e-commerce",
  "Apps and software",
  "Fintech and banking",
  "Telecoms",
  "Food and drink",
  "Fashion and beauty",
  "Entertainment and media",
  "Education",
  "Travel and hospitality",
  "Health and wellness",
  "Gaming",
  "Agency (on behalf of a client)",
  "Creator or personal brand",
  "Other",
] as const;

/** Budget ranges in US dollars, for the whole campaign. Ranges, not a number: an applicant rarely knows it to the dollar. */
export const BUDGET_RANGES = ["Under $100", "$100 – $500", "$500 – $2,000", "$2,000 – $10,000", "Over $10,000", "Not decided yet"] as const;

export const CAMPAIGN_DURATIONS = ["1 week", "2 weeks", "1 month", "3 months", "Ongoing", "Not decided yet"] as const;

/** A sender may submit this many forms an hour from one network address. */
export const ENQUIRIES_PER_HOUR = 5;

/** A real person takes longer than this to fill the form; a script posts at once. */
export const MIN_FILL_MS = 3000;

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const website = z
  .string()
  .trim()
  .max(300)
  .optional()
  .transform((v) => (v ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : null))
  .refine((v) => {
    if (v === null) return true;
    try {
      const u = new URL(v);
      return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".");
    } catch {
      return false;
    }
  }, "Enter a website address such as example.com");

const common = {
  businessName: text(120).min(1, "Enter your business or brand name"),
  contactName: text(120).min(1, "Enter your name"),
  email: text(254).email("Enter a valid email address"),
  website,
  // the honeypot: a hidden field a person never fills. Anything in it marks the send as automated.
  company_url: z.string().max(500).optional(),
  // when the form was opened (ms since epoch), to catch instant automated posts
  startedAt: z.number().int().nonnegative().optional(),
  consent: z.literal(true, { errorMap: () => ({ message: "Please agree to the privacy notice" }) }),
};

export const applicationSchema = z.object({
  kind: z.literal("application"),
  ...common,
  category: z.enum(BUSINESS_CATEGORIES, { errorMap: () => ({ message: "Choose a business category" }) }),
  budget: z.enum(BUDGET_RANGES, { errorMap: () => ({ message: "Choose a budget" }) }),
  countries: optional(300),
  placements: z.array(text(80).min(1)).max(30).default([]),
  duration: z.enum(CAMPAIGN_DURATIONS, { errorMap: () => ({ message: "Choose a campaign duration" }) }),
  message: text(4000).min(20, "Tell us about your campaign in at least 20 characters"),
});

export const contactSchema = z.object({
  kind: z.literal("contact"),
  ...common,
  message: text(4000).min(10, "Write a message of at least 10 characters"),
});

export const enquirySchema = z.discriminatedUnion("kind", [applicationSchema, contactSchema]);
export type EnquiryInput = z.input<typeof enquirySchema>;
export type Enquiry = z.output<typeof enquirySchema>;

/** Was this send automated? The honeypot was filled, or the form was sent faster than a person can type. */
export function looksAutomated(e: Pick<Enquiry, "company_url" | "startedAt">, now: number = Date.now()): boolean {
  if (e.company_url && e.company_url.trim()) return true;
  if (typeof e.startedAt === "number" && e.startedAt > 0 && now - e.startedAt < MIN_FILL_MS) return true;
  return false;
}

/** The database row for a valid enquiry. */
export function enquiryRow(e: Enquiry, ipHash: string | null) {
  const application = e.kind === "application" ? e : null;
  return {
    kind: e.kind,
    business_name: e.businessName,
    contact_name: e.contactName,
    email: e.email.toLowerCase(),
    website: e.website,
    category: application?.category ?? null,
    budget: application?.budget ?? null,
    countries: application?.countries ?? null,
    placements: application?.placements ?? [],
    duration: application?.duration ?? null,
    message: e.message,
    ip_hash: ipHash,
  };
}

export const ENQUIRY_STATUSES = ["new", "in_review", "contacted", "approved", "declined", "closed", "spam"] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];
