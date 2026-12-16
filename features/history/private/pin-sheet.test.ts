import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
  Owner 2026-12-16: "make the pin auto confirm after the fourth digit so users don't have to manually click confirm".
  Every new PIN is 4 digits and each step moves on by itself when full; an older 4-6 digit PIN still has a way in.
*/
const src = readFileSync(join(process.cwd(), "features/history/private/pin-sheet.tsx"), "utf8");
const ok = (s: string) =>
  // every PIN step is exactly 4 (the 8-digit emailed code aside) — nothing left at "max: 6" in the table
  (s.match(/field: "(pin|confirm|current|next)", min: 4, max: 4 \}/g) ?? []).length === 8 &&
  !/field: "(pin|confirm|current|next)", min: 4, max: 6/.test(s) &&
  // a full step moves on with no tap
  s.includes("if (open && entry.length === s.max) next();") &&
  // Continue is drawn only for a step that can be longer
  s.includes("{s.max > s.min ? (") &&
  // the way in for an older, longer PIN — on the steps that type an existing PIN only
  s.includes('const OLD_PIN_FIELDS = new Set<Step["field"]>(["pin", "current"]);') &&
  s.includes("const s: Step = oldPinStep && longer ? { ...base, max: 6 } : base;") &&
  s.includes(">\n            PIN longer than 4 digits?\n          </button>");

describe("the Private PIN confirms on its fourth digit", () => {
  it("is wired", () => {
    expect(ok(src)).toBe(true);
  });
  it("teeth: a 6-digit step, no auto-advance, or no way in for an older PIN fails", () => {
    expect(ok(src.replace('{ prompt: "Create a 4-digit Private PIN", field: "pin", min: 4, max: 4 }', '{ prompt: "x", field: "pin", min: 4, max: 6 }'))).toBe(false);
    expect(ok(src.replace("if (open && entry.length === s.max) next();", ""))).toBe(false);
    expect(ok(src.replaceAll("PIN longer than 4 digits?", ""))).toBe(false);
  });
});
