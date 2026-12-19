/**
 * Exclusive pricing "as inquiry" (0360, owner 2026-12-18): "The users who own the content can label the price or set
 * as inquiry; inquiry has an auto message set by the user that, when another user clicks Inquire, talks about the
 * content's price, quality, benefits and periods." Pure rules, shared by the server and tests.
 */
import { createHash } from "node:crypto";

export type PricingMode = "price" | "inquiry";
export const INQUIRY_MESSAGE_MAX = 1000;
/** What the member says when they tap Inquire (the creator's auto message answers it). */
export const INQUIRY_OPENER = "Hi! I'd like to know more about your Exclusive content.";

export const isPricingMode = (v: unknown): v is PricingMode => v === "price" || v === "inquiry";

/** A creator's auto message: trimmed plain text, 1–1000 characters, no markup. */
export function cleanInquiryMessage(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "Write your inquiry message as text." };
  const v = raw.replace(/\r\n/g, "\n").trim();
  if (!v) return { ok: true, value: null };
  if (v.length > INQUIRY_MESSAGE_MAX) return { ok: false, error: `Keep the inquiry message to ${INQUIRY_MESSAGE_MAX} characters.` };
  if (/[<>]/.test(v) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) return { ok: false, error: "Use plain text in the inquiry message." };
  return { ok: true, value: v };
}

/** Inquiry needs a message to send: switching to inquiry without one is refused. */
export function inquiryReady(mode: PricingMode, message: string | null): boolean {
  return mode === "price" || !!message;
}

/**
 * The messages' idempotency keys: one per member, creator and UTC day, so tapping Inquire again the same day opens
 * the chat without posting the pair again. A UUID shape (the messages' clientId), made from a hash.
 */
export function inquiryClientId(memberId: string, creatorId: string, part: "opener" | "auto", day = new Date().toISOString().slice(0, 10)): string {
  const h = createHash("sha256").update(`frenz:inquiry:${memberId}:${creatorId}:${day}:${part}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
