import { SITE_URL } from "@/lib/site";

/**
 * Resend transactional email — used for sign-in codes (and future product
 * email). Calls Resend's REST API directly with fetch: no SDK dependency, so
 * package-lock never changes and the worker image is unaffected. No-ops
 * cleanly when RESEND_API_KEY is unset (local dev without email).
 *
 * `RESEND_FROM` must be a sender on a domain verified in the Resend dashboard
 * (e.g. "Frenz <login@frenzsave.com>").
 */

const API_KEY = process.env.RESEND_API_KEY;
const FROM = process.env.RESEND_FROM || "Frenz <login@frenzsave.com>";
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || "support@frenzsave.com";
// The support desk's own sender (2026-10-26, owner: "send them an email with the support@frenzsave.com mail") — the same
// verified frenzsave.com domain as RESEND_FROM, so Resend accepts it without another domain.
const SUPPORT_FROM = process.env.SUPPORT_FROM || `Frenz Support <${SUPPORT_EMAIL}>`;
// Keep in sync with Supabase Auth's "Email OTP expiration" setting.
const EXPIRY_MINUTES = Number(process.env.OTP_EXPIRY_MINUTES || 60);

export const hasResend = !!API_KEY;

async function send(to: string, subject: string, html: string, text: string, headers?: Record<string, string>, from: string = FROM): Promise<boolean> {
  if (!API_KEY) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      // A real reply_to (instead of a dead-end noreply) and a from display
      // name that matches the subject's brand mention both read as more
      // trustworthy to spam filters than a bare transactional blast.
      body: JSON.stringify({ from, to: [to], subject, html, text, reply_to: SUPPORT_EMAIL, ...(headers ? { headers } : {}) }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'SF Mono',SFMono-Regular,Consolas,'Liberation Mono',Menlo,monospace";

/**
 * The premium sign-in code email: real brand mark, the code as individual
 * digit chips (the unmistakable visual focus), expiry + security notice +
 * support footer. Table-based with inline styles (email clients ignore
 * stylesheets); a hidden preheader gives inbox list views a clean, branded
 * preview instead of an arbitrary snippet of the visible body. Dark-mode
 * friendly colors; the only remote asset is the small brand icon, so it
 * still renders correctly (just without the icon) if a client blocks images.
 */
export function sendOtpEmail(to: string, code: string): Promise<boolean> {
  const expiry = EXPIRY_MINUTES >= 60 ? `${Math.round(EXPIRY_MINUTES / 60)} hour${EXPIRY_MINUTES >= 120 ? "s" : ""}` : `${EXPIRY_MINUTES} minutes`;
  const year = new Date().getFullYear();
  const preheader = `Your code is ${code} — it expires in ${expiry}. Never share it with anyone.`;

  const digitCells = code
    .split("")
    .map(
      (d) =>
        `<td style="width:34px;height:44px;background:#f4f4f9;border:1px solid #e6e6f0;border-radius:10px;text-align:center;font-family:${MONO};font-size:21px;font-weight:700;color:#17171c;">${d}</td>`,
    )
    .join(`<td style="width:7px;font-size:0;line-height:0;">&nbsp;</td>`);

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>Your Frenz sign-in code</title>
</head>
<body style="margin:0;padding:0;background:#eef0f7;">
  <div style="display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0;">
    ${preheader}${"&#8203; ".repeat(60)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f7;padding:40px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border-radius:24px;border:1px solid #ececf2;overflow:hidden;">
        <tr><td style="height:5px;background:linear-gradient(90deg,#0A84FF,#6C4DFF,#c026d3);font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:40px 40px 0;text-align:center;">
          <img src="${SITE_URL}/brand/frenz-logo.png" width="52" height="52" alt="Frenz" style="display:block;margin:0 auto 14px;border-radius:13px;">
          <span style="font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:-0.02em;">
            <span style="color:#17171c;">Frenz</span><span style="color:#0A84FF;">Save</span>
          </span>
        </td></tr>
        <tr><td style="padding:26px 40px 0;text-align:center;font-family:${FONT};">
          <p style="margin:0;font-size:19px;font-weight:800;color:#111116;">Your sign-in code</p>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#6b6b76;">Enter this code to finish signing in. It expires in ${expiry}.</p>
        </td></tr>
        <tr><td style="padding:26px 40px 0;">
          <table role="presentation" align="center" cellpadding="0" cellspacing="0"><tr>${digitCells}</tr></table>
        </td></tr>
        <tr><td style="padding:26px 40px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f6ff;border:1px solid #ece9fb;border-radius:14px;">
            <tr><td style="padding:14px 18px;font-family:${FONT};font-size:12.5px;line-height:1.6;color:#5d5d68;">
              Didn't request this? You can safely ignore this email — no one can sign in without the code above. Never share it with anyone; Frenz will never ask you for it.
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:28px 40px 32px;font-family:${FONT};">
          <p style="margin:0;border-top:1px solid #ececf2;padding-top:16px;font-size:12px;line-height:1.6;color:#a0a0aa;">
            Need help? Contact <a href="mailto:${SUPPORT_EMAIL}" style="color:#6C4DFF;text-decoration:none;">${SUPPORT_EMAIL}</a><br>
            Frenz · Save. Discover. Meet.
          </p>
          <p style="margin:10px 0 0;font-size:11px;line-height:1.6;color:#b6b6c0;">
            You're receiving this email because a sign-in code was requested for ${to} on Frenz.
            This is an automated security message — replies go to our support inbox.<br>
            &copy; ${year} Frenz. All rights reserved.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = `Your Frenz sign-in code: ${code}\n\nEnter this code to finish signing in. It expires in ${expiry}.\n\nIf you didn't request this code, you can safely ignore this email. Never share this code with anyone.\n\nNeed help? ${SUPPORT_EMAIL}\n\nYou're receiving this email because a sign-in code was requested for ${to} on Frenz.\n(c) ${year} Frenz. All rights reserved.`;

  return send(to, `${code} is your Frenz sign-in code`, html, text);
}

/**
 * A general branded transactional email — product notices like a support reply.
 * Same premium shell as the sign-in code email (brand mark, gradient rule,
 * optional CTA button, support footer), so every email the product sends looks
 * like one family. No-ops cleanly when RESEND_API_KEY is unset.
 */
export interface RenderedEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string> | undefined;
  from: string;
}

/**
 * Phase 4 (2026-11-03): the product email as it WOULD be sent — the admin's campaign preview renders exactly this, and
 * sendProductEmail sends exactly this. Pure: no network.
 */
export function renderProductEmail(
  to: string,
  opts: {
    subject: string;
    heading: string;
    intro: string;
    body?: string;
    /**
     * Phase 4: one picture under the intro (a campaign's illustration). Only an https image on this site or the existing
     * media storage is drawn — anything else is left out. Its `alt` shows as text when a mail client blocks images.
     * ALREADY ESCAPED by the caller.
     */
    image?: { src: string; alt: string };
    ctaLabel?: string;
    ctaHref?: string;
    /**
     * The person this is about, shown as a photo + name + @handle row (owner 2026-10-11:
     * "like a proper high grade social media app"). ALREADY ESCAPED by the caller;
     * `avatarUrl` must be an https URL or it is left out (the initial shows instead).
     */
    person?: { name: string; handle: string | null; avatarUrl: string | null };
    /**
     * Part 11: an OPTIONAL email's unsubscribe URL (lib/email/consent.ts). It adds a visible
     * "Unsubscribe" link in the footer and the RFC 8058 one-click headers (List-Unsubscribe +
     * List-Unsubscribe-Post), which Resend passes through as custom headers. Transactional and
     * security email never carries it. Must be an https URL on this site.
     */
    unsubscribeUrl?: string;
    /**
     * Phase 3 (2026-11-03): "marketing" words the footer for a PRODUCT-UPDATE email — the member did not
     * necessarily choose these (owner decision D1: sent until they turn them off), so the footer never claims
     * they did, and its link turns off product updates only. Omitted: the optional-email footer, unchanged.
     */
    unsubscribeScope?: "marketing";
    /**
     * Frenz Gift Coin Part 4.1: a "Manage notification settings" link in the footer (where a member turns this kind of
     * email off). Must be an https URL on this site, like the unsubscribe link.
     */
    settingsHref?: string;
    /** "support": sent from the support desk (Frenz Support <support@frenzsave.com>) — an admin's own email to a member. */
    sender?: "support";
    /** An exact From line (the admin's instant email, lib/email/admin-send.ts — always an @frenzsave.com address). Wins over `sender`. */
    from?: string;
  },
): RenderedEmail {
  const year = new Date().getFullYear();
  const pp = opts.person;
  const unsubLine =
    opts.unsubscribeScope === "marketing"
      ? { why: "Frenz sends product updates unless you turn them off.", link: "Unsubscribe from product updates" }
      : { why: "You get this because you chose email updates.", link: "Unsubscribe from optional emails" };
  const unsub = opts.unsubscribeUrl && opts.unsubscribeUrl.startsWith(`${SITE_URL}/`) && /^[^\s"'<>]+$/.test(opts.unsubscribeUrl) ? opts.unsubscribeUrl : null;
  const manage = opts.settingsHref && opts.settingsHref.startsWith(`${SITE_URL}/`) && /^[^\s"'<>]+$/.test(opts.settingsHref) ? opts.settingsHref : null;
  const avatar = pp?.avatarUrl && /^https:\/\/[^\s"'<>]+$/.test(pp.avatarUrl)
    ? `<img src="${pp.avatarUrl}" width="56" height="56" alt="" style="display:block;margin:0 auto;width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid #ece9fb;">`
    : pp
      ? `<div style="margin:0 auto;width:56px;height:56px;border-radius:50%;background:#6C4DFF;color:#ffffff;font-family:${FONT};font-size:22px;font-weight:800;line-height:56px;text-align:center;">${pp.name.replace(/^@/, "").charAt(0).toUpperCase() || "F"}</div>`
      : "";
  const personRow = pp
    ? `<tr><td style="padding:22px 40px 0;text-align:center;font-family:${FONT};">
        ${avatar}
        <p style="margin:10px 0 0;font-size:15px;font-weight:700;color:#111116;">${pp.name}</p>
        ${pp.handle ? `<p style="margin:2px 0 0;font-size:13px;color:#8a8a96;">@${pp.handle}</p>` : ""}
      </td></tr>`
    : "";
  const imageRow =
    opts.image && allowedImage(opts.image.src)
      ? `<tr><td style="padding:22px 40px 0;text-align:center;"><img src="${opts.image.src}" width="380" alt="${opts.image.alt}" style="display:block;margin:0 auto;width:100%;max-width:380px;height:auto;border-radius:16px;background:#f7f6ff;color:#6b6b76;font-family:${FONT};font-size:13px;"></td></tr>`
      : "";
  const cta =
    opts.ctaLabel && opts.ctaHref
      ? `<tr><td style="padding:24px 40px 0;text-align:center;">
          <a href="${opts.ctaHref}" style="display:inline-block;background:#0A84FF;color:#ffffff;font-family:${FONT};font-size:14px;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:12px;">${opts.ctaLabel}</a>
        </td></tr>`
      : "";
  const body = opts.body
    ? `<tr><td style="padding:22px 40px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f6ff;border:1px solid #ece9fb;border-radius:14px;">
          <tr><td style="padding:16px 18px;font-family:${FONT};font-size:14px;line-height:1.6;color:#3b3b46;white-space:pre-wrap;">${opts.body}</td></tr>
        </table>
      </td></tr>`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${opts.heading}</title></head>
<body style="margin:0;padding:0;background:#eef0f7;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f7;padding:40px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border-radius:24px;border:1px solid #ececf2;overflow:hidden;">
        <tr><td style="height:5px;background:linear-gradient(90deg,#0A84FF,#6C4DFF,#c026d3);font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:40px 40px 0;text-align:center;">
          <img src="${SITE_URL}/brand/frenz-logo.png" width="52" height="52" alt="Frenz" style="display:block;margin:0 auto 14px;border-radius:13px;">
          <span style="font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:-0.02em;"><span style="color:#17171c;">Frenz</span><span style="color:#0A84FF;">Save</span></span>
        </td></tr>
        <tr><td style="padding:26px 40px 0;text-align:center;font-family:${FONT};">
          <p style="margin:0;font-size:19px;font-weight:800;color:#111116;">${opts.heading}</p>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#6b6b76;">${opts.intro}</p>
        </td></tr>
        ${imageRow}
        ${personRow}
        ${body}
        ${cta}
        <tr><td style="padding:28px 40px 32px;font-family:${FONT};">
          <p style="margin:0;border-top:1px solid #ececf2;padding-top:16px;font-size:12px;line-height:1.6;color:#a0a0aa;">
            Need more help? Contact <a href="mailto:${SUPPORT_EMAIL}" style="color:#6C4DFF;text-decoration:none;">${SUPPORT_EMAIL}</a><br>
            &copy; ${year} Frenz. All rights reserved.${manage ? `<br><a href="${manage}" style="color:#6C4DFF;text-decoration:underline;">Manage notification settings</a>` : ""}${unsub ? `<br>${unsubLine.why} <a href="${unsub}" style="color:#6C4DFF;text-decoration:underline;">${unsubLine.link}</a>` : ""}
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = `${opts.heading}\n\n${opts.intro}${opts.body ? `\n\n${opts.body}` : ""}${opts.ctaHref ? `\n\n${opts.ctaLabel ?? "Open"}: ${opts.ctaHref}` : ""}\n\nNeed more help? ${SUPPORT_EMAIL}\n(c) ${year} Frenz.${manage ? `\nManage notification settings: ${manage}` : ""}${unsub ? `\n${unsubLine.link}: ${unsub}` : ""}`;

  return { to, subject: opts.subject, html, text, headers: unsub ? { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined, from: opts.from ?? (opts.sender === "support" ? SUPPORT_FROM : FROM) };
}

/** The image hosts a product email may draw from: this site, and the media storage it already uses. */
function allowedImage(src: string): boolean {
  if (!/^https:\/\/[^\s"'<>]+$/.test(src)) return false;
  try {
    const host = new URL(src).host;
    const own = [SITE_URL, process.env.R2_PUBLIC_BASE_URL].filter((u): u is string => !!u).map((u) => new URL(u).host);
    return own.includes(host);
  } catch {
    return false;
  }
}

/**
 * A general branded email — product notices like a support reply. See renderProductEmail for the layout; this sends
 * exactly what it renders. No-ops cleanly when RESEND_API_KEY is unset.
 */
export function sendProductEmail(to: string, opts: Parameters<typeof renderProductEmail>[1]): Promise<boolean> {
  return sendRendered(renderProductEmail(to, opts));
}

/**
 * Up to 100 rendered emails in ONE Resend call (POST /emails/batch) — the admin's instant email to many members
 * (lib/email/admin-send.ts). Resend accepts or refuses the whole batch, so the answer is all or nothing.
 * `idempotencyKey`: the same key within 24 h is not sent again (a retried or double-tapped send), so it must be
 * stable for the batch — never minted per call.
 */
export async function sendRenderedBatch(items: RenderedEmail[], idempotencyKey: string): Promise<{ ok: boolean; status: number }> {
  if (!API_KEY || !items.length || items.length > 100) return { ok: false, status: 0 };
  try {
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey.slice(0, 256) },
      body: JSON.stringify(items.map((r) => ({ from: r.from, to: [r.to], subject: r.subject, html: r.html, text: r.text, reply_to: SUPPORT_EMAIL, ...(r.headers ? { headers: r.headers } : {}) }))),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** Send an email already rendered by renderProductEmail (Phase 4: the admin's own campaign test, lib/email/member-email.ts). */
export function sendRendered(r: RenderedEmail): Promise<boolean> {
  return send(r.to, r.subject, r.html, r.text, r.headers, r.from);
}

/* ────────────────────────────────────────────────────────────────────────────
 *  Frenz AI deposit receipt / invoice
 *  Owner, 2026-09-13: "they should receive a push notification and an email
 *  notification of the successful or failed deposit, with an invoice."
 * ────────────────────────────────────────────────────────────────────────── */

/** The minimum an HTML email may not trust: provider text and addresses. */
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

export interface TopupReceipt {
  /** "success" renders an invoice; "failed" renders the decline and a retry. */
  outcome: "success" | "failed";
  /** Our invoice number, derived from the reference — see lib/ai/topup-notify.ts. */
  invoiceNumber: string;
  /** Paystack's reference, for support conversations. */
  reference: string;
  /** Already formatted with its currency symbol, e.g. "₦2,000.00". */
  amount: string;
  currency: string;
  /** Already formatted. Only on success. */
  balanceAfter?: string | null;
  /** Human date, e.g. "13 Sep 2026, 09:14". */
  when: string;
  /** "card", "bank_transfer", "ussd"… as Paystack names it, or null. */
  channel?: string | null;
  /** Paystack's customer-facing status line on failure ("Insufficient Funds"). */
  reason?: string | null;
  /** Where "View your statement" / "Try again" goes. */
  ctaHref: string;
}

function channelLabel(channel: string | null | undefined): string {
  if (!channel) return "Paystack";
  const map: Record<string, string> = {
    card: "Card",
    bank: "Bank",
    bank_transfer: "Bank transfer",
    ussd: "USSD",
    qr: "QR",
    mobile_money: "Mobile money",
    eft: "EFT",
    apple_pay: "Apple Pay",
  };
  return map[channel] ?? channel.replace(/_/g, " ");
}

/**
 * The receipt, as a real itemised table — invoice number, date, what was
 * bought, how it was paid, the reference, and the balance it left — inside
 * the same branded shell as every other email the product sends.
 */
export function sendTopupReceiptEmail(to: string, r: TopupReceipt): Promise<boolean> {
  const year = new Date().getFullYear();
  const ok = r.outcome === "success";
  const heading = ok ? "Deposit received" : "Deposit didn't go through";
  const intro = ok
    ? `${r.amount} was added to your Frenz AI balance.`
    : `We couldn't complete your ${r.amount} deposit${r.reason ? ` — ${esc(r.reason)}` : ""}. Nothing was charged to your balance.`;
  const rows: [string, string][] = [
    [ok ? "Invoice" : "Attempt", esc(r.invoiceNumber)],
    ["Date", esc(r.when)],
    ["Item", "Frenz AI balance top-up"],
    ["Amount", esc(r.amount)],
    ["Paid via", esc(channelLabel(r.channel))],
    ["Reference", esc(r.reference)],
  ];
  if (ok && r.balanceAfter) rows.push(["Balance after", esc(r.balanceAfter)]);
  if (!ok && r.reason) rows.push(["Reason", esc(r.reason)]);
  const status = ok
    ? `<span style="display:inline-block;background:#e8f7ee;color:#137a3a;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;">PAID</span>`
    : `<span style="display:inline-block;background:#fdecec;color:#b42318;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;">FAILED</span>`;
  const table = rows
    .map(
      ([k, v], i) =>
        `<tr>
          <td style="padding:10px 0;border-top:${i === 0 ? "0" : "1px solid #ececf2"};font-family:${FONT};font-size:13px;color:#6b6b76;">${k}</td>
          <td style="padding:10px 0;border-top:${i === 0 ? "0" : "1px solid #ececf2"};font-family:${k === "Reference" ? MONO : FONT};font-size:13px;color:#17171c;text-align:right;font-weight:${k === "Amount" || k === "Balance after" ? "700" : "500"};">${v}</td>
        </tr>`,
    )
    .join("");
  const ctaLabel = ok ? "View your statement" : "Try again";
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${heading}</title></head>
<body style="margin:0;padding:0;background:#eef0f7;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef0f7;padding:40px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border-radius:24px;border:1px solid #ececf2;overflow:hidden;">
        <tr><td style="height:5px;background:linear-gradient(90deg,#0A84FF,#6C4DFF,#c026d3);font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:40px 40px 0;text-align:center;">
          <img src="${SITE_URL}/brand/frenz-logo.png" width="52" height="52" alt="Frenz" style="display:block;margin:0 auto 14px;border-radius:13px;">
          <span style="font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:-0.02em;"><span style="color:#17171c;">Frenz</span><span style="color:#0A84FF;">Save</span></span>
        </td></tr>
        <tr><td style="padding:26px 40px 0;text-align:center;font-family:${FONT};">
          <p style="margin:0 0 10px;">${status}</p>
          <p style="margin:0;font-size:19px;font-weight:800;color:#111116;">${heading}</p>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#6b6b76;">${intro}</p>
        </td></tr>
        <tr><td style="padding:22px 40px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f6ff;border:1px solid #ece9fb;border-radius:14px;">
            <tr><td style="padding:6px 18px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${table}</table>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:24px 40px 0;text-align:center;">
          <a href="${r.ctaHref}" style="display:inline-block;background:#0A84FF;color:#ffffff;font-family:${FONT};font-size:14px;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:12px;">${ctaLabel}</a>
        </td></tr>
        <tr><td style="padding:28px 40px 32px;font-family:${FONT};">
          <p style="margin:0;border-top:1px solid #ececf2;padding-top:16px;font-size:12px;line-height:1.6;color:#a0a0aa;">
            Questions about this ${ok ? "invoice" : "payment"}? Contact <a href="mailto:${SUPPORT_EMAIL}" style="color:#6C4DFF;text-decoration:none;">${SUPPORT_EMAIL}</a> and quote the reference above.<br>
            Payments are processed by Paystack. Frenz never sees or stores your card details.<br>
            &copy; ${year} Frenz. All rights reserved.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text =
    `${heading}\n\n${ok ? `${r.amount} was added to your Frenz AI balance.` : `We couldn't complete your ${r.amount} deposit${r.reason ? ` — ${r.reason}` : ""}. Nothing was charged to your balance.`}\n\n` +
    rows.map(([k, v]) => `${k}: ${v.replace(/&[a-z#0-9]+;/g, "")}`).join("\n") +
    `\n\n${ctaLabel}: ${r.ctaHref}\n\nQuestions? ${SUPPORT_EMAIL} — quote the reference above.\nPayments are processed by Paystack. Frenz never sees or stores your card details.\n(c) ${year} Frenz.`;
  const subject = ok
    ? `Receipt ${r.invoiceNumber} — ${r.amount} added to your Frenz AI balance`
    : `Your ${r.amount} Frenz AI deposit didn't go through`;
  return send(to, subject, html, text);
}

/**
 * The admin dashboard lock's emailed LINK (0301, owner 2026-10-28: "reset mail sent to the email not code"): first
 * setup, or a PIN reset after the dashboard passwords were proved. A button, never a code. Plain and short on purpose.
 */
export function sendAdminLockLinkEmail(to: string, purpose: "setup" | "pin_reset", url: string, minutes: number): Promise<boolean> {
  const title = purpose === "setup" ? "Set up your admin dashboard lock" : "Reset your admin dashboard PIN";
  const lead =
    purpose === "setup"
      ? "Open this link to choose your admin dashboard password and PIN."
      : "Your dashboard passwords were confirmed. Open this link to choose a new admin PIN.";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f4f4f6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6;padding:40px 16px;"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border-radius:20px;border:1px solid #e8e8ee;">
      <tr><td style="padding:36px 36px 0;font-family:${FONT};">
        <p style="margin:0;font-size:19px;font-weight:800;color:#12111A;">${title}</p>
        <p style="margin:10px 0 0;font-size:14px;line-height:1.6;color:#5d5d68;">${lead} It works once and expires in ${minutes} minutes. You must be signed in to the admin account it was sent for.</p>
      </td></tr>
      <tr><td style="padding:26px 36px 0;font-family:${FONT};">
        <a href="${url}" style="display:inline-block;background:#12111A;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 22px;border-radius:14px;">${purpose === "setup" ? "Set up the lock" : "Choose a new PIN"}</a>
      </td></tr>
      <tr><td style="padding:26px 36px 32px;font-family:${FONT};font-size:12.5px;line-height:1.6;color:#8a8a94;">
        Didn't ask for this? Someone may be signed in to your admin account. Change your account password and tell the other admins.
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  const text = `${title}\n\n${lead} It works once and expires in ${minutes} minutes. You must be signed in to the admin account it was sent for.\n\n${url}\n\nDidn't ask for this? Someone may be signed in to your admin account. Change your account password and tell the other admins.`;
  return send(to, title, html, text);
}
