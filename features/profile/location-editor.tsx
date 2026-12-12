"use client";

import { announceSaved } from "@/features/app-shell/use-refresh-after-save";
import { Building2, Check, ChevronRight, Eye, Globe2, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";
import { LOCATION_VISIBILITIES, LOCATION_VISIBILITY_LABELS, type LocationVisibility, type MemberLocation } from "@/lib/profile/location";
import { cn } from "@/lib/utils";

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

/**
 * The Location section (owner 2026-12-12: "premium and professional, a native app style", right under the username on
 * the Identity page): the page's own grouped rows — an icon tile, a title, the value on the right. Country and Who can
 * see it open the phone's own picker (a native select laid over the row); City is typed in place. Every change saves
 * on its own — no web-form Save button; a quiet "Saved" by the section label says it landed.
 */
export function LocationSettings() {
  const [loc, setLoc] = useState<MemberLocation | null>(null);
  const [city, setCity] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | string>("idle");
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetch("/api/profile/location")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { location?: MemberLocation | null } | null) => {
        if (!alive) return;
        const l = j?.location ?? EMPTY_LOCATION;
        setLoc(l);
        setCity(l.city ?? "");
      })
      .catch(() => alive && setLoc(EMPTY_LOCATION));
    return () => {
      alive = false;
    };
  }, []);

  const save = async (next: MemberLocation) => {
    setLoc(next);
    setStatus("saving");
    const err = await saveLocation(next);
    setStatus(err ?? "saved");
    if (!err) announceSaved();
  };
  const commitCity = () => {
    if (!loc) return;
    const c = city.trim() || null;
    if (c !== (loc.city ?? null)) void save({ ...loc, city: c });
  };

  const ROW = "relative flex min-h-[64px] items-center gap-3 px-3.5 py-3";
  const TILE = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset";
  // the native picker covers the whole row, invisible: the tap anywhere on the row opens it (16 px: iOS never zooms)
  const PICKER = "absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 text-[16px]";

  return (
    <section className="mt-7" aria-labelledby="loc-h">
      <div className="flex items-baseline justify-between px-1.5">
        <p id="loc-h" className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Location</p>
        <span role="status" className="text-[11px] font-semibold text-muted-foreground">
          {status === "saving" ? "Saving…" : status === "saved" ? (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"><Check className="h-3 w-3" aria-hidden /> Saved</span>
          ) : status !== "idle" ? <span className="text-rose-500">{status}</span> : null}
        </span>
      </div>
      <p className="mt-0.5 px-1.5 text-xs text-muted-foreground">Optional. Shows under your bio, only to the people you choose.</p>
      <div className="mt-2 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
        {loc ? (
          <div className="divide-y divide-border/60">
            <button type="button" className={cn(ROW, "w-full text-left active:bg-muted/60")} onClick={() => setPicking(true)} aria-haspopup="dialog">
              <span className={cn(TILE, "bg-violet-500/12 text-violet-500 ring-violet-500/25 dark:text-violet-400")}><Globe2 className="h-[19px] w-[19px]" aria-hidden /></span>
              <span className="min-w-0 flex-1 text-sm font-semibold">Country</span>
              <span className={cn("max-w-[55%] truncate text-sm font-semibold", loc.countryCode ? "text-foreground" : "text-muted-foreground")}>{loc.countryCode ? countryName(loc.countryCode) : "Add"}</span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />
            </button>
            <label className={ROW}>
              <span className={cn(TILE, "bg-blue-500/12 text-blue-500 ring-blue-500/25 dark:text-blue-400")}><Building2 className="h-[19px] w-[19px]" aria-hidden /></span>
              <span className="shrink-0 text-sm font-semibold">City</span>
              <input
                aria-label="City"
                value={city}
                maxLength={60}
                placeholder="Add"
                enterKeyHint="done"
                onChange={(e) => setCity(e.target.value)}
                onBlur={commitCity}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className="min-w-0 flex-1 bg-transparent text-right text-[16px] font-semibold text-foreground outline-none placeholder:font-semibold placeholder:text-muted-foreground"
              />
            </label>
            <label className={ROW}>
              <span className={cn(TILE, "bg-emerald-500/12 text-emerald-500 ring-emerald-500/25 dark:text-emerald-400")}><Eye className="h-[19px] w-[19px]" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Who can see it</span>
                <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">Only me, Friends or Everyone.</span>
              </span>
              <span className="text-sm font-semibold">{LOCATION_VISIBILITY_LABELS[loc.visibility]}</span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />
              <select aria-label="Who can see your location" className={PICKER} value={loc.visibility} onChange={(e) => void save({ ...loc, visibility: e.target.value as LocationVisibility })}>
                {LOCATION_VISIBILITIES.map((v) => (
                  <option key={v} value={v}>
                    {LOCATION_VISIBILITY_LABELS[v]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="flex min-h-[64px] items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />
          </div>
        )}
      </div>
      {picking && loc ? (
        <CountryPicker
          value={loc.countryCode}
          onClose={() => setPicking(false)}
          onPick={(code) => {
            setPicking(false);
            if (code !== loc.countryCode) void save({ ...loc, countryCode: code });
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * The country picker (owner 2026-12-12: "search country and all organised well"): a sheet with a search field and the
 * countries A to Z under letter headings, the current one ticked. Search matches the start of any word first, then
 * anywhere in the name. Portaled (a fixed sheet inside a transformed parent would be pinned to it). No flag emoji.
 */
function CountryPicker({ value, onPick, onClose }: { value: string | null; onPick: (code: string | null) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const all = useMemo(() => COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name)), []);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return all;
    const starts = all.filter((c) => c.name.toLowerCase().split(/[\s,()-]+/).some((w) => w.startsWith(t)) || c.code.toLowerCase() === t);
    const rest = all.filter((c) => !starts.includes(c) && c.name.toLowerCase().includes(t));
    return [...starts, ...rest];
  }, [q, all]);
  const groups = useMemo(() => {
    if (q.trim()) return [{ letter: "", items: list }];
    const m = new Map<string, typeof list>();
    for (const c of list) {
      const L = c.name.charAt(0).toUpperCase();
      if (!m.has(L)) m.set(L, []);
      m.get(L)!.push(c);
    }
    return [...m.entries()].map(([letter, items]) => ({ letter, items }));
  }, [list, q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Choose your country">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-background shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4">
          <h2 className="text-[17px] font-bold">Country</h2>
          <button type="button" onClick={onClose} className="min-h-[40px] px-2 text-[15px] font-semibold text-[#5B3FD6] dark:text-[#C4B5FF]">
            Done
          </button>
        </div>
        <div className="px-4 pb-3">
          <label className="flex min-h-[44px] items-center gap-2 rounded-xl bg-muted px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search countries"
              aria-label="Search countries"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
          {!q.trim() ? (
            <button type="button" onClick={() => onPick(null)} className="flex min-h-[48px] w-full items-center justify-between px-5 text-left text-[15px] text-muted-foreground active:bg-muted/60">
              Not set
              {value === null ? <Check className="h-[18px] w-[18px] text-[#5B3FD6] dark:text-[#C4B5FF]" aria-hidden /> : null}
            </button>
          ) : null}
          {groups.map((g) => (
            <div key={g.letter || "results"}>
              {g.letter ? <p className="sticky top-0 z-10 bg-background/95 px-5 pb-1 pt-3 text-[12px] font-bold uppercase tracking-[0.1em] text-muted-foreground backdrop-blur">{g.letter}</p> : null}
              <ul>
                {g.items.map((c) => (
                  <li key={c.code}>
                    <button
                      type="button"
                      onClick={() => onPick(c.code)}
                      aria-current={c.code === value ? "true" : undefined}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 px-5 text-left text-[15px] font-medium active:bg-muted/60"
                    >
                      <span className="truncate">{c.name}</span>
                      {c.code === value ? <Check className="h-[18px] w-[18px] shrink-0 text-[#5B3FD6] dark:text-[#C4B5FF]" aria-hidden /> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {list.length === 0 ? <p className="px-5 py-8 text-center text-sm text-muted-foreground">No country matches &ldquo;{q.trim()}&rdquo;.</p> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
