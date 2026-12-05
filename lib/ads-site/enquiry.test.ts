import { describe, expect, it } from "vitest";

import { MIN_FILL_MS, enquiryRow, enquirySchema, looksAutomated } from "./enquiry";

const application = {
  kind: "application" as const,
  businessName: "Acme Foods",
  contactName: "Ada Obi",
  email: "Ada@Acme.example",
  website: "acme.example",
  category: "Food and drink",
  budget: "$500 – $2,000",
  countries: "Nigeria, Ghana",
  placements: ["Feed", "Reels"],
  duration: "1 month",
  message: "Launching a new snack line in Lagos and Accra in January.",
  consent: true as const,
};

describe("ad site forms", () => {
  it("accepts a complete application and normalises it for the database", () => {
    const p = enquirySchema.safeParse(application);
    expect(p.success).toBe(true);
    const row = enquiryRow(p.success ? p.data : (null as never), "hash");
    expect(row).toMatchObject({ kind: "application", email: "ada@acme.example", website: "https://acme.example", placements: ["Feed", "Reels"], ip_hash: "hash" });
  });

  it("accepts a contact message without the campaign fields", () => {
    const p = enquirySchema.safeParse({ kind: "contact", businessName: "Acme", contactName: "Ada", email: "a@b.co", message: "Hello there team", consent: true });
    expect(p.success).toBe(true);
    if (p.success) expect(enquiryRow(p.data, null)).toMatchObject({ category: null, budget: null, placements: [] });
  });

  it("teeth: refuses what a real application must not lack", () => {
    expect(enquirySchema.safeParse({ ...application, email: "not-an-email" }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...application, consent: false }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...application, budget: "a million" }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...application, message: "too short" }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...application, website: "javascript:alert(1)" }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...application, businessName: "x".repeat(121) }).success).toBe(false);
    expect(enquirySchema.safeParse({ ...application, kind: "other" }).success).toBe(false);
  });

  it("spots automated sends: the honeypot, or a form sent faster than a person can type", () => {
    const now = 1_000_000;
    expect(looksAutomated({ company_url: "http://spam.example", startedAt: undefined }, now)).toBe(true);
    expect(looksAutomated({ company_url: undefined, startedAt: now - 500 }, now)).toBe(true);
    expect(looksAutomated({ company_url: undefined, startedAt: now - MIN_FILL_MS - 1 }, now)).toBe(false);
    expect(looksAutomated({ company_url: "  ", startedAt: undefined }, now)).toBe(false);
  });
});
