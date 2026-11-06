import type { ReactNode } from "react";

/** The small layout pieces of Admin → Ads → the small-business settings, in the admin's existing look. */
export function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-0.5 text-[11.5px] text-muted-foreground">{hint}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[3rem] items-center justify-between gap-3 border-t border-border/60 py-2 first:border-0">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </div>
  );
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
