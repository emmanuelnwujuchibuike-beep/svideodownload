import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { AI_ERRORS } from "@/lib/ai/errors";
import { iphoneFreeOnly } from "@/lib/ai/ios-rule";

/** Every AI route where money moves. Each must refuse the iPhone app before funding (App Store 3.1.1). */
const MONEY_ROUTES = [
  "app/api/ai/jobs/[id]/start/route.ts",
  "app/api/ai/text-to-audio/jobs/route.ts",
  "app/api/ai/lip-sync/jobs/[id]/start/route.ts",
  "app/api/ai/voice-clones/jobs/[id]/start/route.ts",
  "app/api/ai/character-replace/jobs/[id]/start/route.ts",
  "app/api/ai/character-replace/jobs/[id]/retry/route.ts",
  "app/api/ai/character-replace/batches/[id]/start/route.ts",
];

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const guarded = (src: string) => /if \(iphoneFreeOnly\(_?request\)\) return fail\("IOS_FREE_ONLY"\)/.test(src);

describe("the iPhone app runs free Frenz AI only", () => {
  it("knows the iPhone app by its X-Client header and nothing else", () => {
    const req = (h?: string) => new Request("https://x.test/api", h ? { headers: { "x-client": h } } : {});
    expect(iphoneFreeOnly(req("ios"))).toBe(true);
    expect(iphoneFreeOnly(req("android"))).toBe(false);
    expect(iphoneFreeOnly(req())).toBe(false);
  });

  it.each(MONEY_ROUTES)("%s refuses the iPhone app", (p) => {
    expect(guarded(read(p))).toBe(true);
  });

  it("the guard check has teeth: a route without it fails", () => {
    expect(guarded('export async function POST(request: Request) {\n  return fail("FEATURE_UNAVAILABLE");\n}')).toBe(false);
  });

  it("the video tools make only the complimentary video for the iPhone app", () => {
    const route = read("app/api/ai/video/jobs/route.ts");
    const create = read("lib/ai/video/create.ts");
    expect(route).toMatch(/freeOnly: iphoneFreeOnly\(request\)/);
    // the refusal comes before the included / credits / wallet decisions
    const refusal = create.indexOf('if (opts.freeOnly && !complimentary) return refuse("IOS_FREE_ONLY")');
    expect(refusal).toBeGreaterThan(0);
    expect(refusal).toBeLessThan(create.indexOf("const included = !complimentary"));
  });

  it("the refusal names no price and points nowhere else to pay", () => {
    const msg = AI_ERRORS.IOS_FREE_ONLY.message;
    expect(msg).not.toMatch(/\$|₦|price|buy|top up|website|web|subscribe|pro\b/i);
  });
});
