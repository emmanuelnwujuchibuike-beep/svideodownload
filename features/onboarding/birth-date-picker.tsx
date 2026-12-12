"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

/*
  Date of birth as Day / Month / Year (owner's screenshot, 2026-12-12: the "Date of birth" field on the sign-up page
  was a blank gap). An EMPTY <input type="date"> on iOS Safari draws nothing at all — no box, no placeholder — so the
  field looked missing. Three selects always show their label, open the native wheel on a phone, and need no typing.

  The value is the same "YYYY-MM-DD" the age check reads (lib/age/age.ts checkBirthDate), and "" until all three are
  chosen; an impossible day (31 April) is caught by that same check and explained under the field.
*/

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function BirthDatePicker({
  onChange,
  className,
  selectClassName,
  idPrefix = "dob",
}: {
  onChange: (iso: string) => void;
  className?: string;
  selectClassName?: string;
  idPrefix?: string;
}) {
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 101 }, (_, i) => String(thisYear - i));

  const set = (d: string, m: string, y: string) => {
    setDay(d);
    setMonth(m);
    setYear(y);
    onChange(d && m && y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : "");
  };

  const field = (id: string, label: string, value: string, options: { value: string; label: string }[], pick: (v: string) => void, grow: string) => (
    <div className={cn("relative", grow)}>
      <select
        id={id}
        aria-label={label}
        value={value}
        onChange={(e) => pick(e.target.value)}
        className={cn(
          "h-12 w-full appearance-none rounded-xl bg-background pl-3.5 pr-8 text-[15px] outline-none ring-1 ring-inset ring-border transition focus:ring-2 focus:ring-primary",
          value ? "text-foreground" : "text-muted-foreground",
          selectClassName,
        )}
      >
        <option value="" disabled>
          {label}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  );

  return (
    <div className={cn("flex gap-2", className)} role="group" aria-label="Date of birth">
      {field(`${idPrefix}-day`, "Day", day, Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })), (v) => set(v, month, year), "w-[26%]")}
      {field(`${idPrefix}-month`, "Month", month, MONTHS.map((m, i) => ({ value: String(i + 1), label: m })), (v) => set(day, v, year), "flex-1")}
      {field(`${idPrefix}-year`, "Year", year, years.map((y) => ({ value: y, label: y })), (v) => set(day, month, v), "w-[30%]")}
    </div>
  );
}
