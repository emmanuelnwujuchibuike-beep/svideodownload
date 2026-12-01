"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/*
  ── THE ADMIN SETTINGS KIT (owner 2026-12-01: "make all the sections in admin dashboard like this new design and
  arrangement" — the Download limits / Batch limits layout) ───────────────────────────────────────────────────────────

  Every admin section is built from these few parts, so they all read the same way on a phone:
    · SettingsCard   — a titled card (icon, title, one line of explanation, an optional action on the right).
    · SettingsTable  — rows × columns of values: "who / what" on the left, the numbers on the right.
    · NumberBox      — a right-aligned whole-number box; empty can mean "use the default", shown grey.
    · SettingRow     — one labelled control on a line (a switch, a select, a single number, a text box).
    · Toggle         — an accessible on/off switch.
    · SaveBar        — the one Save button at the end of a section, with its result next to it.
  Plain Tailwind tokens only (bg-card, border-border, text-muted-foreground …): light and dark themes come for free.
*/

export function SettingsCard({ icon, title, subtitle, action, children, className }: { icon?: ReactNode; title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-border bg-card p-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold">
            {icon ? (
              <span className="shrink-0 text-primary [&>svg]:h-4 [&>svg]:w-4" aria-hidden>
                {icon}
              </span>
            ) : null}
            {title}
          </h3>
          {subtitle ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A number cell: its value (null = empty), the default shown grey when empty, and its bounds. */
export interface NumberCell {
  value: number | null;
  set: (v: number | null) => void;
  fallback: string;
  max: number;
  min?: number;
  /** false = the box may not be left empty */
  optional: boolean;
}

export interface SettingsTableRow {
  label: string;
  hint?: string;
  cells: NumberCell[];
}

/** Rows × columns. The same grid in every card: a flexible label column, then one fixed column per value. */
export function SettingsTable({ columns, rows, labelHeader = "Who" }: { columns: string[]; rows: SettingsTableRow[]; labelHeader?: string }) {
  const grid = columns.length === 1 ? "grid-cols-[minmax(0,1fr)_7rem] sm:grid-cols-[minmax(0,1fr)_8rem]" : columns.length === 2 ? "grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] sm:grid-cols-[minmax(0,1fr)_8rem_8rem]" : "grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)] sm:grid-cols-[minmax(0,1fr)_repeat(3,7rem)]";
  return (
    <div role="table" className="text-sm">
      <div role="row" className={cn("grid gap-2 pb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground", grid)}>
        <span role="columnheader">{labelHeader}</span>
        {columns.map((c) => (
          <span key={c} role="columnheader" className="text-right">
            {c}
          </span>
        ))}
      </div>
      {rows.map((row) => (
        <div role="row" key={row.label} className={cn("grid items-center gap-2 border-t border-border/70 py-2", grid)}>
          <span role="rowheader" className="min-w-0">
            <span className="block font-medium">{row.label}</span>
            {row.hint ? <span className="block text-[11.5px] leading-snug text-muted-foreground">{row.hint}</span> : null}
          </span>
          {row.cells.map((cell, i) => (
            <NumberBox key={i} cell={cell} label={`${row.label}: ${columns[i] ?? ""}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function NumberBox({ cell, label, step = 1 }: { cell: NumberCell; label: string; step?: number }) {
  const { value, set, fallback, max, min = 0, optional } = cell;
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => {
    setText(value === null ? "" : String(value));
  }, [value]);
  const whole = step === 1;
  const parsed = text.trim() === "" ? null : Number(text);
  const invalid = parsed === null ? !optional : !Number.isFinite(parsed) || (whole && !Number.isInteger(parsed)) || parsed < min || parsed > max;
  return (
    <input
      role="cell"
      type="number"
      inputMode={whole ? "numeric" : "decimal"}
      min={min}
      max={max}
      step={step}
      value={text}
      placeholder={fallback}
      aria-label={label}
      aria-invalid={invalid}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim() === "" ? null : Number(e.target.value);
        if (v === null ? optional : Number.isFinite(v) && (!whole || Number.isInteger(v)) && v >= min && v <= max) set(v);
      }}
      className={cn(
        "h-10 w-full rounded-xl bg-background px-3 text-right text-sm tabular-nums outline-none ring-1 ring-inset placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-primary",
        invalid ? "ring-rose-500" : "ring-border",
      )}
    />
  );
}

/** A text box in the kit's look (prices, labels, short text). `wide` fills the row on a phone. */
export function TextBox({ value, onChange, label, placeholder, maxLength, inputMode, wide }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; maxLength?: number; inputMode?: "text" | "decimal" | "numeric"; wide?: boolean }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      placeholder={placeholder}
      maxLength={maxLength}
      inputMode={inputMode}
      className={cn("h-10 rounded-xl bg-background px-3 text-right text-sm outline-none ring-1 ring-inset ring-border placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-primary", wide ? "w-44 sm:w-56" : "w-32 sm:w-40")}
    />
  );
}

/** One labelled control on a line — the label (and its hint) left, the control right. */
export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border/70 py-2.5 text-sm first:border-t-0 first:pt-0">
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {hint ? <span className="block text-[11.5px] leading-snug text-muted-foreground">{hint}</span> : null}
      </span>
      <span className="shrink-0">{children}</span>
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-7 w-12 items-center rounded-full transition disabled:opacity-50", checked ? "bg-emerald-600" : "bg-secondary ring-1 ring-inset ring-border")}
    >
      <span className={cn("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-6" : "translate-x-1")} />
    </button>
  );
}

export function SaveBar({ busy, onSave, label = "Save", note, disabled }: { busy: boolean; onSave: () => void; label?: string; note?: { ok: boolean; text: string } | null; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
      <button type="button" disabled={busy || disabled} onClick={onSave} className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl bg-foreground px-5 text-sm font-semibold text-background disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} {label}
      </button>
      {note ? (
        <span role="status" className={cn("text-sm", note.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>
          {note.text}
        </span>
      ) : null}
    </div>
  );
}
