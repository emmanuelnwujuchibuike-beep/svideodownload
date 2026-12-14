import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OrderScreen } from "@/features/store/order-screen";
import { memberOrder } from "@/lib/store/orders";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your order · Wallet", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** /wallet/store/orders/:id — one of the member's own orders; the code itself is fetched by the screen (POST, logged). */
export default async function StoreOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/wallet/store");
  // never a "Page not found" for a member (owner rule): an order that is not theirs, or not there, goes back to the store
  if (!UUID.test(id)) redirect("/wallet/store");
  const order = await memberOrder(user.id, id);
  if (!order) redirect("/wallet/store");
  return <OrderScreen initial={order} isNew={(await searchParams).new === "1"} />;
}
