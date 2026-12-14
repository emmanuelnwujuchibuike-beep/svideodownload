import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** /wallet/store — the digital codes now sit right under the wallet dashboard (owner 2026-12-14): old links land there. */
export default async function StorePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/wallet");
  redirect("/wallet#digital-codes");
}
