import "server-only";

import { alertEmailHtml, sendAdminEmail } from "@/lib/notify";
import { sendPushToUser } from "@/lib/push/web-push";
import { resolveAdminUserIds } from "@/lib/support/chat";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Tell the admins about every payment, the moment it succeeds (owner,
 * 2026-10-10: "make admin receive push notification of any funding and where it
 * was from, either AI funding, subscribers or advertisers, with details on
 * email and push").
 *
 * The trigger on ai_topup_attempts (0218) queues one admin_funding_alerts row
 * per successful payment, from whatever path settled it. This flush claims each
 * unsent row (sent_at stamped BEFORE sending, so two flushes never both send)
 * and announces it by push to every admin device and by email. It runs after
 * webhooks settle and from the 10-minute reconcile job, so nothing waits long
 * and nothing is missed. Before 0218 runs, the table is missing and this is a
 * no-op.
 */

/** Where a payment came from, in the owner's words. `itemId` names the plan of a site subscription. */
export function fundingSource(purpose: string, itemId?: string | null): string {
  if (purpose === "ad_campaign") return "Advertiser payment";
  if (purpose === "ai_subscription") return "AI subscription";
  // Pro / Business (2026-11-30: these used to fall through to "AI credit funding")
  if (purpose === "site_subscription") return /^business/i.test(itemId ?? "") ? "Business subscription" : "Pro subscription";
  // the Pro free trial's card-validity and fraud-prevention fee (0332) — kept, never credited toward Pro
  if (purpose === "pro_trial_fee") return "Pro trial card check";
  // Frenz Coin Part 4: a member's coin deposit — their money on hold in their wallet, not AI-credit funding
  if (purpose === "coin_deposit") return "Frenz Coin deposit";
  return "AI credit funding";
}

/** Money in a currency's minor unit, as text — the code, never a guessed symbol. */
export function formatMinor(amountMinor: number, currency: string): string {
  const major = amountMinor / 100;
  return `${currency.toUpperCase()} ${major.toLocaleString("en-US", { minimumFractionDigits: major % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

interface AlertRow {
  reference: string;
  user_id: string | null;
  purpose: string;
  amount_cents: number;
  currency: string;
  provider: string | null;
  item_id: string | null;
  created_at: string;
}

export async function flushFundingAlerts(limit = 20): Promise<{ sent: number }> {
  const db = createAdminClient();
  const { data, error } = await db.from("admin_funding_alerts").select("*").is("sent_at", null).order("created_at", { ascending: true }).limit(limit);
  if (error || !data?.length) return { sent: 0 };
  const admins = await resolveAdminUserIds().catch(() => [] as string[]);
  let sent = 0;
  for (const row of data as AlertRow[]) {
    // claim first: a concurrent flush that loses this race sends nothing
    const { data: claimed } = await db.from("admin_funding_alerts").update({ sent_at: new Date().toISOString() }).eq("reference", row.reference).is("sent_at", null).select("reference");
    if (!claimed?.length) continue;
    const { data: payer } = row.user_id ? await db.from("profiles").select("handle, display_name, email").eq("id", row.user_id).maybeSingle() : { data: null };
    const p = payer as { handle?: string | null; display_name?: string | null; email?: string | null } | null;
    const who = p?.display_name || (p?.handle ? `@${p.handle}` : "A member");
    const source = fundingSource(row.purpose, row.item_id);
    const amount = formatMinor(row.amount_cents, row.currency);
    const detail = [source, row.provider ? `via ${row.provider}` : null].filter(Boolean).join(" ");

    await Promise.allSettled(
      admins.map((id) =>
        sendPushToUser(id, {
          title: `${amount} received — ${source}`,
          body: `${who}${p?.handle ? ` (@${p.handle})` : ""} · ${detail}`,
          url: "/admin#revenue",
          tag: `funding:${row.reference}`,
        }),
      ),
    );
    await sendAdminEmail(
      `${amount} received — ${source}`,
      alertEmailHtml({
        heading: `${amount} received`,
        intro: `${source}. A payment just succeeded.`,
        rows: [
          { label: "Source", value: source },
          { label: "Amount", value: amount },
          { label: "From", value: [who, p?.handle ? `@${p.handle}` : null, p?.email].filter(Boolean).join(" · ") },
          { label: "Provider", value: row.provider ?? "—" },
          ...(row.item_id ? [{ label: row.purpose === "ad_campaign" ? "Campaign" : "Item", value: row.item_id }] : []),
          { label: "Reference", value: row.reference },
          { label: "Time (UTC)", value: new Date(row.created_at).toISOString().replace("T", " ").slice(0, 16) },
        ],
        footnote: "Sent once per successful payment. Totals are on the admin Revenue panel.",
      }),
    ).catch(() => false);
    sent += 1;
  }
  return { sent };
}

/**
 * ── A PAYMENT THAT NEVER TOUCHES ai_topup_attempts (owner, 2026-11-30: "admin no longer receive email or push when a
 * user subscribe") ────────────────────────────────────────────────────────────────────────────────────────────────────
 * The 0218 trigger only sees payments that settle an attempt row. A Pro / Business plan paid by Paystack card (its
 * checkout writes no attempt row) and any plan paid from the Frenz Coin wallet never did — and since members moved to
 * those two paths, not one subscription in 30 days was announced (checked 2026-11-30: 5 paid plans, 0 alerts). This
 * queues the same row the trigger writes, keyed by the payment's own reference (a redelivered webhook, the return page
 * and the webhook together still announce it once), then sends it at once. Never throws: an alert must never fail a payment.
 */
export async function queueFundingAlert(a: { reference: string; userId: string | null; purpose: string; amountMinor: number; currency: string; provider: string; itemId?: string | null }): Promise<void> {
  if (!a.reference || !Number.isFinite(a.amountMinor) || a.amountMinor <= 0) return;
  try {
    const { error } = await createAdminClient()
      .from("admin_funding_alerts")
      .upsert({ reference: a.reference.slice(0, 200), user_id: a.userId, purpose: a.purpose, amount_cents: Math.round(a.amountMinor), currency: (a.currency || "NGN").toUpperCase(), provider: a.provider, item_id: a.itemId ?? null }, { onConflict: "reference", ignoreDuplicates: true });
    if (error) {
      console.error("[funding-alerts] queue failed", { code: error.code });
      return;
    }
    flushFundingAlertsSoon();
  } catch {
    /* an alert is never worth a failed payment */
  }
}

/**
 * Flush soon, without holding the caller: after the response when inside a
 * request (next/server `after`), straight away otherwise (a cron, a script).
 * A failed flush is harmless — the 10-minute reconcile job sends what is left.
 */
export function flushFundingAlertsSoon(): void {
  const run = () => flushFundingAlerts().catch(() => ({ sent: 0 }));
  void import("next/server")
    .then(({ after }) => {
      try {
        after(run);
      } catch {
        void run();
      }
    })
    .catch(() => void run());
}
