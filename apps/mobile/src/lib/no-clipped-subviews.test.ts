import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
  "Why does the app suddenly turn full white when scrolling" (owner, 2026-12-19). removeClippedSubviews went onto the
  Home feed and Explore lists on 2026-12-18; on iOS it detaches rows that scroll off and can fail to put them back —
  worst under a tall header and with native video views — so the list draws blank while you scroll. Nowhere in the app.
*/
const SRC = join(__dirname, "..");
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files(full, out);
    else if (name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("lists never blank out while scrolling", () => {
  it("no screen turns on removeClippedSubviews", () => {
    const offenders = files(SRC).filter((f) => /\bremoveClippedSubviews\b(?!\s*=\s*\{\s*false\s*\})/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("the guard has teeth", () => {
    expect(/\bremoveClippedSubviews\b(?!\s*=\s*\{\s*false\s*\})/.test("<FlatList removeClippedSubviews />")).toBe(true);
  });
});
