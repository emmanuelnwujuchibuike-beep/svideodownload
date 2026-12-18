/** The member's store calls (0351). Every price and status comes from the server; nothing here decides money. */
export type OrderStage = "confirming_payment" | "processing" | "securing_code" | "delivered" | "returned" | "needs_attention";

export interface StoreProduct {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  redemptionCountry: string | null;
  instructions: string | null;
  priceCents: number;
  imageUrl: string | null;
}

export interface MemberOrder {
  id: string;
  reference: string;
  productName: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  redemptionCountry: string | null;
  instructions: string | null;
  priceCents: number;
  status: string;
  stage: OrderStage;
  createdAt: string;
  deliveredAt: string | null;
  failureReason: string | null;
  /** 0358: a top-up (airtime, data, a bill) has no code — it was delivered to `recipient` */
  kind?: "code" | "topup";
  service?: "airtime" | "data" | "bill" | null;
  recipient?: string | null;
  operatorName?: string | null;
}

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string; body?: Record<string, unknown> };

async function call<T>(url: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const res = await fetch(url, { ...init, cache: "no-store", credentials: "same-origin", headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, status: res.status, error: typeof body.error === "string" ? body.error : "Something went wrong. Please try again.", body };
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, status: 0, error: "You're offline. Check your connection and try again." };
  }
}

export const storeApi = {
  buy: (input: { productId: string; expectedCents: number; country: string | null; idempotencyKey: string }) => call<{ order: MemberOrder }>("/api/store/orders", { method: "POST", body: JSON.stringify(input) }),
  order: (id: string, signal?: AbortSignal) => call<{ order: MemberOrder }>(`/api/store/orders/${encodeURIComponent(id)}`, { signal }),
  reveal: (id: string) => call<{ code: string; pin: string | null; serial: string | null }>(`/api/store/orders/${encodeURIComponent(id)}/reveal`, { method: "POST" }),
};

export function usd(cents: number): string {
  return `$${Math.floor(cents / 100).toLocaleString("en-US")}.${String(cents % 100).padStart(2, "0")}`;
}

export function faceValue(minor: number | null, currency: string | null): string | null {
  if (minor == null || !currency) return null;
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : currency === "NGN" ? "₦" : `${currency} `;
  const whole = minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
  return `${sym}${Number(whole).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

const REGION = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
export function countryName(code: string): string {
  try {
    return REGION?.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export function newIdempotencyKey(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return `buy_${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
