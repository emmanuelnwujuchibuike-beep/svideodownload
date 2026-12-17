import path from "node:path";

import { defineConfig } from "vitest/config";

/**
 * Deliberately minimal: this suite covers pure, side-effect-free logic
 * (ranking, personalization, offline-queue decisions, feed helpers) — no
 * DOM/jsdom environment or React Testing Library needed. Component/E2E
 * testing is a separate, bigger investment not attempted in this pass (see
 * docs/PROJECT_NOTES.md's Testing Strategy entry for why).
 */
export default defineConfig({
  // tsconfig keeps JSX for Next ("preserve"); a test that renders a component's first-paint markup
  // (react-dom/server, no DOM — features/wallet/wallet.test.ts) needs it compiled.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // `server-only` throws outside an RSC build; under test it is a no-op
      // so server modules (the quote verifier, the funding router) can be
      // exercised directly. See lib/testing/server-only-stub.ts.
      "server-only": path.resolve(__dirname, "lib/testing/server-only-stub.ts"),
    },
  },
  test: {
    include: ["**/*.test.ts"],
    // apps/mobile has its own toolchain and tests (cd apps/mobile && npm test).
    exclude: ["node_modules/**", ".next/**", "apps/**"],
  },
});
