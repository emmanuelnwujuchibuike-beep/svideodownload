/** The store's words and small rules (0351), kept apart from the screen so they are tested on their own. */
import type { StoreOrderStage, StoreProduct } from "@frenzsave/sdk";

/** What each order stage means to the member. Every stage the server can answer is here (store-spec.test.ts). */
export const STAGE_TEXT: Record<StoreOrderStage, { label: string; body: string; done: boolean }> = {
  confirming_payment: { label: "Taking payment", body: "Your coins are being taken from your wallet.", done: false },
  processing: { label: "Ordering", body: "Your code is being ordered from the supplier.", done: false },
  securing_code: { label: "Securing your code", body: "This can take a minute. You can leave this screen: the code will be in My codes.", done: false },
  delivered: { label: "Ready", body: "Your code is ready.", done: true },
  returned: { label: "Refunded", body: "The code couldn't be delivered, so your coins went back to your wallet.", done: true },
  needs_attention: { label: "Being checked", body: "Our team is checking this order. Your coins are safe: you'll get the code or a refund.", done: true },
};

/** "50.00 USD" — the face value the code is worth, in its own currency. */
export function faceValueText(minor: number | null, currency: string | null): string | null {
  if (minor === null || !currency) return null;
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

/** The categories in the order the store first lists them. */
export function categoriesOf(products: StoreProduct[]): string[] {
  return [...new Set(products.map((p) => p.category))];
}

/** Products in one category (or all), matching a search on name or brand. */
export function filterProducts(products: StoreProduct[], category: string | null, query: string): StoreProduct[] {
  const q = query.trim().toLowerCase();
  return products.filter((p) => (!category || p.category === category) && (!q || p.name.toLowerCase().includes(q) || (p.brand ?? "").toLowerCase().includes(q)));
}

/** Poll while an order is still being worked on, at most this long. */
export const ORDER_POLL_MS = 3_000;
export const ORDER_POLL_LIMIT = 40;
