import { NextResponse } from "next/server";

import { cleanLocation, type LocationVisibility } from "@/lib/profile/location";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const missing = (m: string) => /schema cache|does not exist/i.test(m);

/** GET — the signed-in member's own location (0344). */
export async function GET(request: Request) {
  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: NO_STORE });
  const { data, error } = await supabase.from("member_locations").select("country_code, city, visibility").eq("user_id", user.id).maybeSingle();
  if (error && !missing(error.message)) return NextResponse.json({ error: "Couldn't load your location." }, { status: 500, headers: NO_STORE });
  const r = (data ?? null) as { country_code: string | null; city: string | null; visibility: LocationVisibility } | null;
  return NextResponse.json({ location: r ? { countryCode: r.country_code, city: r.city, visibility: r.visibility } : null }, { headers: NO_STORE });
}

/** PUT { countryCode, city, visibility } — set or change it; both empty clears the place (the visibility choice stays). */
export async function PUT(request: Request) {
  // Website cookie or the native app's Bearer token; either way the client acts as the member (RLS applies).
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: NO_STORE });
  const loc = cleanLocation(await request.json().catch(() => null));
  if (!loc) return NextResponse.json({ error: "Choose a country from the list and a city of up to 60 letters." }, { status: 400, headers: NO_STORE });
  const { error } = await supabase
    .from("member_locations")
    .upsert({ user_id: user.id, country_code: loc.countryCode, city: loc.city, visibility: loc.visibility, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) {
    return missing(error.message)
      ? NextResponse.json({ error: "Location arrives with the next update." }, { status: 503, headers: NO_STORE })
      : NextResponse.json({ error: "Couldn't save your location. Try again." }, { status: 500, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, location: loc }, { headers: NO_STORE });
}
