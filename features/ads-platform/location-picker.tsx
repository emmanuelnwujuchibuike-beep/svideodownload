"use client";

import { MapPin, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { compactCount, estimateMonthlyReach, publicAudience, type PublicAudience } from "@/lib/ads-platform/public-offer";
import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";
import { MAX_TARGETS, type TargetLocation } from "@/lib/ads-platform/targeting";

import { loadReach, type Reach } from "./reach-client";

/** Listed first, with every country that has measured traffic. Every other country follows, A to Z (owner, 2026-11-06). */
const COMMON_COUNTRIES = ["NG", "GH", "KE", "ZA", "US", "GB", "CA"];
/** The first choice: no targeting, so the ad shows to everyone in every country. */
const EVERYWHERE = "*";
const byName = (codes: readonly string[]) => codes.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name));
const ALL_COUNTRIES = byName(COUNTRY_CODES);

/**
 * Where the ad may show (migration 0325). All locations is the default. Reach is an estimate from measured traffic, and
 * when the numbers for a choice aren't there yet it says so rather than guessing.
 */
export function LocationPicker({ targets, placementCodes, onChange }: { targets: TargetLocation[]; placementCodes: string[]; onChange: (t: TargetLocation[]) => void }) {
  const [reach, setReach] = useState<Reach | null>(null);
  const [country, setCountry] = useState(EVERYWHERE);
  const [city, setCity] = useState("");
  useEffect(() => {
    void loadReach().then(setReach);
  }, []);

  const audience: PublicAudience = reach?.audience ?? publicAudience(null);
  const popular = useMemo(() => byName([...new Set([...COMMON_COUNTRIES, ...audience.countries.map((c) => c.code)])]), [audience.countries]);
  const everywhere = country === EVERYWHERE;
  const cities = everywhere ? [] : audience.cities.filter((c) => c.country === country);
  const slotReach = placementCodes.reduce<number | null>((max, code) => {
    const pct = reach?.placements?.[code];
    return typeof pct === "number" ? Math.max(max ?? 0, pct) : max;
  }, null);
  const estimate = estimateMonthlyReach({ audience, slotReachPercent: slotReach, targets });

  const add = () => {
    // "All countries" with places already chosen: this tap clears them, so the ad shows to everyone
    if (everywhere) {
      if (targets.length) onChange([]);
      return;
    }
    if (targets.length >= MAX_TARGETS) return;
    const picked = audience.cities.find((c) => c.country === country && c.city === city);
    const next: TargetLocation = picked ? { country, city: picked.city } : { country };
    if (targets.some((t) => t.country === next.country && t.city === next.city)) return;
    onChange([...targets, next]);
    setCity("");
  };
  const field = "min-h-[3rem] w-full rounded-2xl border border-border bg-card px-3 text-[16px]";

  return (
    <section className="mt-6 rounded-[1.3rem] bg-card p-4 ring-1 ring-inset ring-black/[0.08] dark:ring-white/10" aria-labelledby="ad-locations">
      <h3 id="ad-locations" className="flex items-center gap-1.5 text-[15px] font-semibold">
        <MapPin className="h-4 w-4 text-indigo-600" aria-hidden /> Where should it show?
      </h3>
      <p className="mt-1 text-[13px] leading-snug text-muted-foreground">
        {targets.length ? "Only people in these places see your ad." : "Your ad shows to everyone, in every country. Choose a country to show it only there."}
      </p>

      {targets.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {targets.map((t) => {
            const label = t.city ? `${t.city}, ${countryName(t.country)}` : countryName(t.country);
            return (
              <li key={`${t.country}-${t.city ?? ""}`}>
                <button type="button" aria-label={`Remove ${label}`} onClick={() => onChange(targets.filter((x) => x !== t))} className="inline-flex min-h-[2.75rem] items-center gap-1.5 rounded-full bg-indigo-50 px-3.5 text-[13px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
                  {label} <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <select aria-label="Country" className={field} value={country} onChange={(e) => { setCountry(e.target.value); setCity(""); }}>
          <option value={EVERYWHERE}>All countries — show to everyone</option>
          <optgroup label="Popular">
            {popular.map((c) => (
              <option key={`p-${c.code}`} value={c.code}>{c.name}</option>
            ))}
          </optgroup>
          <optgroup label="Every country, A to Z">
            {ALL_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>{c.name}</option>
            ))}
          </optgroup>
        </select>
        <select aria-label="City" className={field} value={city} disabled={!cities.length} onChange={(e) => setCity(e.target.value)}>
          <option value="">{cities.length ? "The whole country" : everywhere ? "City (choose a country first)" : "The whole country (no city data yet)"}</option>
          {cities.map((c) => (
            <option key={c.city} value={c.city}>{c.city}</option>
          ))}
        </select>
        <button type="button" disabled={everywhere && !targets.length} onClick={add} className="min-h-[3rem] rounded-2xl bg-foreground px-4 text-[14px] font-semibold text-background disabled:opacity-40">
          {everywhere ? (targets.length ? "Show to everyone" : "Showing to everyone") : "Add"}
        </button>
      </div>

      <p className="mt-3 text-[13px] leading-snug" aria-live="polite">
        {estimate !== null && estimate > 0 ? (
          <>
            Estimated reach: <strong className="font-semibold tabular-nums">about {compactCount(estimate)} views a month</strong>
            <span className="text-muted-foreground"> across every ad on this slot, from recent traffic. Not a promise.</span>
          </>
        ) : (
          <span className="text-muted-foreground">We don&apos;t have enough data to estimate reach for this choice yet.</span>
        )}
      </p>
    </section>
  );
}
