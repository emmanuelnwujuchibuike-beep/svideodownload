import path from "node:path";

import { defineConfig } from "vitest/config";

// Pure-logic tests only (no React Native runtime): link checks, storage chunking,
// theme mapping, the API wiring. Same aliases as tsconfig.json.
export default defineConfig({
  resolve: {
    alias: {
      "@frenzsave/sdk": path.resolve(__dirname, "../../lib/sdk/index.ts"),
      "@frenzsave/design-tokens": path.resolve(__dirname, "../../lib/platform/design-tokens.ts"),
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
