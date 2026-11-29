import { z } from "zod";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE ADMIN'S INSTANT EMAIL — what the composer may send (pure, no network)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-11-28: "make admin able to send email to all users, or some, or a particular one instantly and not have
 * to schedule an email campaign … sent with hello@frenzsave.com, support@frenzsave.com or any custom @frenzsave.com".
 *
 * The sender is ALWAYS on frenzsave.com — the one domain verified in Resend — so the composer can pick the name before
 * the @ but never the domain: a From on any other domain would be refused by Resend, or worse, look like spoofing.
 * Shared by the route, the sender and the tests.
 */

export const SENDER_DOMAIN = "frenzsave.com";
export const PRESET_SENDERS = [
  { local: "hello", name: "Frenz" },
  { local: "support", name: "Frenz Support" },
] as const;

/** Lower-case letters, digits, dots, dashes, underscores — starting and ending on a letter or digit, no "..". */
const LOCAL_RE = /^[a-z0-9](?:[a-z0-9._-]{0,38}[a-z0-9])?$/;

export function validLocalPart(local: string): boolean {
  return LOCAL_RE.test(local) && !local.includes("..");
}

/** The display name as it may stand in a From line: no quotes, angle brackets, commas or line breaks. */
export function cleanSenderName(name: string): string {
  return name.replace(/[<>"\\,;:\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "Frenz";
}

/** `Frenz <hello@frenzsave.com>` — null when the part before the @ is not allowed. */
export function fromLine(local: string, name: string): string | null {
  const l = local.trim().toLowerCase();
  if (!validLocalPart(l)) return null;
  return `${cleanSenderName(name)} <${l}@${SENDER_DOMAIN}>`;
}

/** An in-app path (/ai) or a full https link — never javascript:, never quotes that could break out of the href. */
export function safeLink(raw: string): boolean {
  const s = raw.trim();
  if (/^\/(?!\/)[^\s"'<>\\]{0,300}$/.test(s)) return true;
  return /^https:\/\/[^\s"'<>\\]{3,400}$/.test(s);
}

const uuid = z.string().uuid();
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[A-Za-z]{2,}$/;

export const AUDIENCE_MODES = ["all", "members", "one"] as const;
export type AudienceMode = (typeof AUDIENCE_MODES)[number];
/** How many members "Some members" may name in one send. */
export const MAX_PICKED = 500;

export const InstantEmailInput = z
  .object({
    /** One id per composed email, minted ONCE by the composer — a retried or double-tapped send is not sent twice. */
    sendId: uuid,
    from: z.object({ local: z.string().trim().toLowerCase().refine(validLocalPart, "Use letters, digits, dots or dashes before @frenzsave.com"), name: z.string().max(60).default("Frenz") }),
    audience: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("all") }),
      z.object({ mode: z.literal("members"), userIds: z.array(uuid).min(1).max(MAX_PICKED) }),
      z.object({ mode: z.literal("one"), userId: uuid.nullable().default(null), email: z.string().trim().max(254).regex(EMAIL, "Enter a valid email address").nullable().default(null) }),
    ]),
    subject: z.string().trim().min(2).max(150),
    heading: z.string().trim().max(120).default(""),
    body: z.string().trim().min(2).max(6000),
    cta: z
      .object({ label: z.string().trim().min(2).max(40), href: z.string().trim().refine(safeLink, "An in-app path such as /ai or a full https:// link") })
      .nullable()
      .default(null),
  })
  .strict()
  .refine((v) => v.audience.mode !== "one" || !!v.audience.userId || !!v.audience.email, { message: "Pick a member or type an email address", path: ["audience"] });
export type InstantEmailInput = z.infer<typeof InstantEmailInput>;

/** Split into Resend batches (its limit is 100 emails per call). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** One address once: the same inbox never gets the email twice, whatever the case it was stored in. */
export function dedupeByEmail<T extends { email: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const k = r.email.trim().toLowerCase();
    if (!EMAIL.test(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}
