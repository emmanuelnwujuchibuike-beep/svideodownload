/**
 * StoreKit 2 through expo-iap, iPhone only. A purchase is tied to the Frenz account (`appAccountToken` = the member's
 * id, which the server checks); its signed transaction (Apple's JWS) goes to POST /api/apple/transactions; the
 * transaction is finished only when the server answers `finish`. Unfinished ones (a crash, no network) are sent again
 * from `recoverPurchases` when the wallet opens. Nothing here credits a coin: only the server does, after Apple's
 * signature checks out.
 */
import type { AppleTxResult } from "@frenzsave/sdk";
import { fetchProducts, finishTransaction, getAvailablePurchases, initConnection, purchaseErrorListener, purchaseUpdatedListener, requestPurchase, type Product, type Purchase } from "expo-iap";

import { getApi } from "@/lib/api";

import { mayFinish } from "./apple-coins";

let connected: Promise<boolean> | null = null;
function connect(): Promise<boolean> {
  connected ??= initConnection().then(
    (ok) => ok !== false,
    () => {
      connected = null;
      return false;
    },
  );
  return connected;
}

export async function storeProducts(skus: string[]): Promise<Product[]> {
  if (!skus.length || !(await connect())) return [];
  const got = await fetchProducts({ skus, type: "in-app" }).catch(() => null);
  return (got ?? []).filter((p): p is Product => "displayPrice" in p);
}

/** Send purchases to the server and finish those it settles. Returns the server's answer per purchase. */
export async function settle(purchases: Purchase[]): Promise<AppleTxResult[]> {
  const withJws = purchases.filter((p) => !!p.purchaseToken);
  if (!withJws.length) return [];
  const results = await getApi().confirmAppleTransactions(withJws.map((p) => p.purchaseToken!));
  await Promise.all(withJws.map((p, i) => (mayFinish(results[i]) ? finishTransaction({ purchase: p, isConsumable: true }).catch(() => undefined) : undefined)));
  return results;
}

/** Unfinished transactions from an earlier visit: sent again. Quiet on any failure. */
export async function recoverPurchases(): Promise<void> {
  if (!(await connect())) return;
  const open = await getAvailablePurchases().catch(() => []);
  if (open.length) await settle(open).catch(() => undefined);
}

/**
 * Buy one coin pack. Resolves with the server's answer, null when the member cancelled, or throws when StoreKit fails.
 * The listener is set before the request, so a purchase that completes at once is not missed.
 */
export async function buyPack(sku: string, userId: string): Promise<AppleTxResult | null> {
  if (!(await connect())) throw new Error("The App Store isn't available right now.");
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => {
      okSub.remove();
      errSub.remove();
      fn();
    };
    const okSub = purchaseUpdatedListener((p) => {
      if (p.productId !== sku) return;
      void settle([p]).then(
        (r) => done(() => resolve(r[0] ?? { ok: false, finish: false })),
        () => done(() => resolve({ ok: false, finish: false, error: "We couldn't reach Frenz. Your purchase is safe and will be added when you're back online." })),
      );
    });
    const errSub = purchaseErrorListener((e) => done(() => (String(e.code).includes("cancel") ? resolve(null) : reject(new Error(e.message || "The purchase didn't go through.")))));
    requestPurchase({ type: "in-app", request: { apple: { sku, appAccountToken: userId } } }).catch((e: unknown) => done(() => reject(e instanceof Error ? e : new Error("The purchase didn't go through."))));
  });
}
