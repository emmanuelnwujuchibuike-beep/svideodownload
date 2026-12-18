import "server-only";

import { coinMemberLabel, notifyCoin } from "@/lib/coin/notify";
import { alertEmailHtml, sendAdminEmail } from "@/lib/notify";
import { sendPushToUser } from "@/lib/push/web-push";
import { resolveAdminUserIds } from "@/lib/support/chat";
import { usdLabel } from "@/lib/store/money";

/**
 * Store notifications (0351). The member: in-app + push + an emailed receipt, once per order outcome (the coin
 * notification claims). 🔴 A code is NEVER put in a push, an email, a log or analytics — the member opens it in the app.
 */
export interface NotifyOrder {
  id: string;
  reference: string;
  user_id: string;
  product_name: string;
  price_cents: number;
  /** 0358: a top-up (airtime, data, a bill) has no code — the value went to the phone or account */
  kind?: string;
}

export async function notifyOrderDelivered(o: NotifyOrder): Promise<void> {
  const price = usdLabel(Number(o.price_cents));
  if (o.kind === "topup") {
    await notifyCoin(
      o.user_id,
      `store-order:${o.reference}:delivered`,
      "store_order_update",
      { title: "Top-up sent", body: `${o.product_name} was delivered.`, genericBody: "Your top-up was delivered." },
      { priority: "high", email: { subject: `Receipt: ${o.product_name}`, heading: "Your top-up was delivered", intro: `You paid ${price} from your Frenz Coin wallet for ${o.product_name}. The operator confirmed delivery.`, body: `Purchase reference: ${o.reference}.` } },
    );
    return;
  }
  await notifyCoin(
    o.user_id,
    `store-order:${o.reference}:delivered`,
    "store_order_update",
    { title: "Your code is ready", body: `${o.product_name} — tap to open your code in Frenz.`, genericBody: "Your digital code is ready." },
    { priority: "high", email: { subject: `Receipt: ${o.product_name}`, heading: "Your digital code is ready", intro: `You bought ${o.product_name} for ${price} from your Frenz Coin wallet. Open Frenz to see and copy your code.`, body: `Purchase reference: ${o.reference}. Your code is shown only inside Frenz, never by email.` } },
  );
}

export async function notifyOrderReturned(o: NotifyOrder, why: string): Promise<void> {
  const price = usdLabel(Number(o.price_cents));
  await notifyCoin(
    o.user_id,
    `store-order:${o.reference}:returned`,
    "store_order_update",
    { title: "Order not completed", body: `${o.product_name} couldn't be delivered. ${price} is back in your wallet.`, genericBody: "An order couldn't be completed. Your coins are back." },
    { priority: "high", email: { subject: `Order not completed: ${o.product_name}`, heading: "Your coins are back", intro: `We couldn't deliver ${o.product_name}. ${price} has been returned to your Frenz Coin wallet.`, body: `${why} Purchase reference: ${o.reference}.` } },
  );
}

/** The admins: push + email. Never a code. Never throws. */
export async function alertStoreAdmins(title: string, summary: string, rows: { label: string; value: string }[], userId?: string): Promise<void> {
  try {
    const who = userId ? await coinMemberLabel(userId) : null;
    const all = who ? [{ label: "Member", value: who }, ...rows] : rows;
    const admins = await resolveAdminUserIds().catch(() => [] as string[]);
    await Promise.allSettled([
      ...admins.map((id) => sendPushToUser(id, { title, body: summary, url: "/admin#digital-services", tag: `store-admin:${title}`.slice(0, 120) })),
      sendAdminEmail(title, alertEmailHtml({ heading: title, intro: summary, rows: all })),
    ]);
  } catch (e) {
    console.warn("[store/notify] admin alert failed", { error: e instanceof Error ? e.name : "unknown" });
  }
}
