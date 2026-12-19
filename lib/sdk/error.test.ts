import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { FrenzsaveError as FromClient } from "./client";
import { FrenzsaveError } from "./error";
import { FrenzsaveError as FromIndex } from "./index";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

describe("FrenzsaveError on its own", () => {
  it("is the same class from every door", () => {
    expect(FromClient).toBe(FrenzsaveError);
    expect(FromIndex).toBe(FrenzsaveError);
    expect(new FrenzsaveError("x", "m", 400)).toBeInstanceOf(FromIndex);
  });

  it("is taken from @/lib/sdk/error by UI code, so a page never ships the whole client for an instanceof", () => {
    const bad = ["features", "components"].flatMap((d) => files(d)).filter((f) => /import\s*\{[^}]*\bFrenzsaveError\b[^}]*\}\s*from\s*"@\/lib\/sdk"/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
