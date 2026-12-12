"use client";

import { Loader2, MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";
import { LOCATION_VISIBILITIES, LOCATION_VISIBILITY_LABELS, type LocationVisibility, type MemberLocation } from "@/lib/profile/location";

/**
 * Country, city and who can see them (owner, 2026-12-10 — migration 0344). `LocationFields` is the three controls (the
 * welcome step saves them with the account); `LocationSettings` loads and saves on its own (the Privacy page).
 */
const FIELD = "min-h-[2.75rem] w-full rounded-xl border border-border bg-background px-3 text-[16px]";

export function LocationFields({ value, onChange }: { value: MemberLocation; onChange: (v: MemberLocation) => void }) {
  const countries = useMemo(() => COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name)), []);
  return (
    <div className="grid gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <select aria-label="Country" className={FIELD} value={value.countryCode ?? ""} onChange={(e) => onChange({ ...value, countryCode: e.target.value || null })}>
          <option value="">Country</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
        <input aria-label="City" className={FIELD} placeholder="City" maxLength={60} value={value.city ?? ""} onChange={(e) => onChange({ ...value, city: e.target.value || null })} />
      </div>
      <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
        Who can see it
        <select aria-label="Who can see your location" className="min-h-[2.5rem] rounded-xl border border-border bg-background px-2 text-[16px] text-foreground" value={value.visibility} onChange={(e) => onChange({ ...value, visibility: e.target.value as LocationVisibility })}>
          {LOCATION_VISIBILITIES.map((v) => (
            <option key={v} value={v}>
              {LOCATION_VISIBILITY_LABELS[v]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export const EMPTY_LOCATION: MemberLocation = { countryCode: null, city: null, visibility: "public" };

export async function saveLocation(loc: MemberLocation): Promise<string | null> {
  try {
    const res = await fetch("/api/profile/location", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(loc) });
    if (res.ok) return null;
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    return j?.error ?? "Couldn't save your location. Try again.";
  } catch {
    return "Network error.";
  }
}

/** The Privacy page's Location card: loads the member's own, saves on tap. */
export function LocationSettings() {
  const [loc, setLoc] = useState<MemberLocation | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/profile/location")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { location?: MemberLocation | null } | null) => {
        if (alive) setLoc(j?.location ?? EMPTY_LOCATION);
      })
      .catch(() => alive && setLoc(EMPTY_LOCATION));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="loc-h">
      <h2 id="loc-h" className="flex items-center gap-1.5 text-[15px] font-semibold">
        <MapPin className="h-4 w-4 text-frenz-violet" aria-hidden /> Location
      </h2>
      <p className="mb-3 mt-1 text-[13px] text-muted-foreground">Optional. Your country and city show under your bio, only to the people you choose: Only me, Friends or Everyone.</p>
      {loc ? (
        <>
          <LocationFields value={loc} onChange={(v) => { setLoc(v); setMsg(null); }} />
          <div className="mt-3 flex items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const err = await saveLocation(loc);
                setBusy(false);
                setMsg(err ?? "Saved.");
              }}
              className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-full bg-foreground px-5 text-[14px] font-semibold text-background disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Save
            </button>
            {msg ? <span className="text-[13px] text-muted-foreground" role="status">{msg}</span> : null}
          </div>
        </>
      ) : (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />
      )}
    </section>
  );
}
