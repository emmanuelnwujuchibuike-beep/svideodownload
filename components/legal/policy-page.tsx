import { PageShell } from "@/components/layout/page-shell";
import type { Policy } from "@/lib/sdk/policies";

/** A Frenz policy on the website — the same text the native app draws (lib/sdk/policies.ts). */
export function PolicyPage({ policy }: { policy: Policy }) {
  const updated = new Date(`${policy.updated}T12:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <PageShell title={policy.title} subtitle={policy.summary} updated={updated}>
      {policy.sections.map((s) => {
        const bullets = s.body.filter((l) => l.startsWith("• "));
        const paras = s.body.filter((l) => !l.startsWith("• "));
        return (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {paras.map((p) => (
              <p key={p}>{p}</p>
            ))}
            {bullets.length ? (
              <ul>
                {bullets.map((b) => (
                  <li key={b}>{b.slice(2)}</li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </PageShell>
  );
}
