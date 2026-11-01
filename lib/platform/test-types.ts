/**
 * Test-Type Registry — the kinds of automated test the platform runs, and honestly,
 * the kinds it doesn't yet. The brief's testing taxonomy, mapped to real harnesses.
 *
 * `live` types name a harness file that exists (checked by `quality.test.ts`);
 * `planned` types are the ones we've decided to add later, never dressed up as done
 * (no fake load/chaos/visual suites).
 */

export type TestTypeStatus = "live" | "planned";

export interface TestType {
  id: string;
  name: string;
  scope: string;
  /** Repo-relative harness (config/spec/test). Empty only when `planned`. */
  harness: string;
  status: TestTypeStatus;
  note?: string;
}

export const TEST_TYPES: TestType[] = [
  { id: "unit", name: "Unit", scope: "Pure logic across lib/**.", harness: "vitest.config.ts", status: "live" },
  { id: "contract", name: "API contract", scope: "Every /api/v1 endpoint ↔ its route/method.", harness: "lib/platform/api-registry.test.ts", status: "live" },
  { id: "integrity", name: "Registry integrity", scope: "Registries, catalogues and admin wiring can't drift.", harness: "lib/platform/constitution.test.ts", status: "live" },
  { id: "schema", name: "Schema conformance", scope: "Every real table is owned by a data domain.", harness: "lib/platform/data-domains.test.ts", status: "live" },
  { id: "performance-budget", name: "Performance budget", scope: "Per-route First-Load JS ceilings.", harness: "lib/perf/budget.test.ts", status: "live" },
  { id: "offline", name: "Offline behaviour", scope: "The offline action queue's decisions.", harness: "lib/offline/action-queue.test.ts", status: "live" },
  { id: "e2e", name: "End-to-end smoke", scope: "Critical journeys in a real browser.", harness: "playwright.config.ts", status: "live" },

  /* ── built 2026-10-31 (owner: "build all … update the planned") ── */
  { id: "component", name: "Component", scope: "Rendered React components in isolation (react-dom/server, no DOM), asserted on and a11y-audited.", harness: "features/component-a11y.test.ts", status: "live" },
  { id: "integration", name: "Integration (DB)", scope: "Migrations + SQL functions run against a real Postgres (PGlite), with mutants that must fail.", harness: "supabase/tests/0313_story_settings.pglite.mjs", status: "live", note: "One harness per migration in supabase/tests/ (0247 → 0313). Run: copy the harness to a folder with @electric-sql/pglite and run node <file> supabase/migrations." },
  { id: "accessibility", name: "Accessibility (automated)", scope: "Markup a11y rules (alt text, control names, labels, switch state, hidden focus, lang, duplicate ids) on components and on key pages in a real browser.", harness: "e2e/a11y.spec.ts", status: "live", note: "Rules: lib/a11y/audit.ts (not axe-core — no colour-contrast check). Components: features/component-a11y.test.ts. Pages: npm run test:a11y." },
  { id: "visual-regression", name: "Visual regression", scope: "Pixel diffs of stable critical screens (login, privacy, terms) against approved snapshots.", harness: "e2e/visual.spec.ts", status: "live", note: "npm run test:visual; approve a new look with -- --update-snapshots and commit the PNGs. The first run records the baseline." },
  { id: "cross-browser", name: "Cross-browser", scope: "WebKit (iPhone) + Firefox alongside Chromium, the same specs.", harness: "playwright.config.ts", status: "live", note: "npm run test:e2e:cross (needs npx playwright install webkit firefox once per machine)." },
  { id: "load", name: "Load / stress / soak", scope: "Real requests at the public entry routes; p50/p95/p99, error rate, pass/fail thresholds.", harness: "scripts/load-test.mjs", status: "live", note: "npm run test:load -- --url=… [--mode=stress|soak]. Verdict logic unit-tested in lib/perf/load-stats.test.ts." },
  { id: "chaos", name: "Chaos / recovery", scope: "Failure injection on Redis and the database; asserts fail-open for caches and fail-closed for privacy.", harness: "lib/platform/chaos.test.ts", status: "live" },
];

export function getTestTypes(): TestType[] {
  return TEST_TYPES;
}
