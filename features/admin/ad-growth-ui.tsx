import type { ReactNode } from "react";

import { SettingRow, SettingsCard } from "./ui/settings-kit";

/*
  The small layout pieces of Admin → Ads (small-business settings) and Admin → Pro free trial — now the shared admin
  settings kit (owner 2026-12-01: every admin section in the Limits design), so these sections match the rest.
*/
export function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <SettingsCard title={title} subtitle={hint}>
      {children}
    </SettingsCard>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <SettingRow label={label}>{children}</SettingRow>;
}

export function Label({ text, wide, children }: { text: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={wide ? "block text-[11.5px] text-muted-foreground sm:col-span-2" : "block text-[11.5px] text-muted-foreground"}>
      <span className="mb-1 block">{text}</span>
      {children}
    </label>
  );
}

export function TextInput({ value, maxLength, onChange }: { value: string; maxLength: number; onChange: (v: string) => void }) {
  return <input className="min-h-[2.5rem] w-full rounded-xl border border-border bg-background px-3 text-sm" value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />;
}
