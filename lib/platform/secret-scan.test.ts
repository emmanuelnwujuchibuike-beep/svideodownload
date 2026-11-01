import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { scanText } from "./secret-scan";

const ROOT = process.cwd();

describe("secret detection — the rules have teeth", () => {
  it("catches each kind of credential on a fixture", () => {
    const jwt = ["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UifQ", "abcdefghijklmnopqrstuvwxyz012345"].join(".");
    const fixtures: [string, string][] = [
      // built from two halves so this fixture is not itself a committed key header (the scan reads this file too)
      ["private-key", `-----BEGIN ${"PRIVATE"} KEY-----`],
      ["supabase-service-role-jwt", `key: "${jwt}"`],
      ["stripe-live", "sk_live_" + "a".repeat(24)],
      ["flutterwave-secret", "FLWSECK-" + "b".repeat(32) + "-X"],
      ["aws-access-key", "AKIA" + "ABCDEFGHIJKLMNOP"],
      ["github-token", "ghp_" + "c".repeat(36)],
      ["env-secret-assignment", "SUPABASE_SERVICE_ROLE_KEY=" + "d8f".repeat(14)],
    ];
    for (const [rule, text] of fixtures) expect(scanText(text).map((h) => h.rule), rule).toContain(rule);
  });

  it("does not flag the names alone, docs, test placeholders, or reading the env", () => {
    expect(scanText("process.env.SUPABASE_SERVICE_ROLE_KEY")).toEqual([]);
    expect(scanText("Set FLUTTERWAVE_SECRET_KEY in Vercel")).toEqual([]);
    expect(scanText("sk_test_123")).toEqual([]);
    expect(scanText('process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key-for-hmac-derivation";')).toEqual([]);
    expect(scanText("const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;")).toEqual([]);
  });
});

describe("no credential is committed", () => {
  it("every tracked text file is clean", () => {
    let files: string[];
    try {
      files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
    } catch {
      return; // no git (an exported tarball): nothing tracked to scan
    }
    const TEXT = /\.(ts|tsx|js|mjs|cjs|json|md|sql|yml|yaml|toml|env|txt|html|css|sh|ps1|example)$|^\.env/i;
    const SKIP = /^(package-lock\.json|public\/|design\/|.*\.min\.js$)/;
    const problems: string[] = [];
    for (const f of files) {
      if (!TEXT.test(f) || SKIP.test(f)) continue;
      const p = join(ROOT, f);
      try {
        if (statSync(p).size > 2_000_000) continue;
        for (const h of scanText(readFileSync(p, "utf8"))) problems.push(`${f}:${h.line} ${h.rule}`);
      } catch {
        /* a placeholder or deleted file */
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  }, 120_000); // reads every tracked file — several seconds on a OneDrive checkout under a parallel run
});
