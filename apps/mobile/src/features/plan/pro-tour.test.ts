import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { countText, shouldShowTour, surveyAnswer, SURVEY_FEATURES, SURVEY_GOALS, tourFor, type TourSlide } from "./pro-tour";

const repo = resolve(__dirname, "../../../../..");
const features = readFileSync(resolve(repo, "lib/monetization/plan-features.ts"), "utf8");
const survey = readFileSync(resolve(repo, "lib/ai/credits/plan-survey.ts"), "utf8");
const appDir = resolve(__dirname, "../../app");

/** The quoted lines of one exported list in plan-features.ts. */
function list(name: string): string[] {
  const start = features.indexOf(`export const ${name}`);
  const body = features.slice(start, features.indexOf("];", start));
  return [...body.matchAll(/^\s*"([^"]+)",/gm)].map((m) => m[1] as string);
}

/** An expo-router screen for the address: the file itself, or a dynamic [param].tsx beside it. */
function screenExists(href: string): boolean {
  const path = href.slice(1);
  if (existsSync(resolve(appDir, `${path}.tsx`))) return true;
  const dir = resolve(appDir, path, "..");
  return existsSync(dir) && readdirSync(dir).some((f) => /^\[[a-z]+\]\.tsx$/i.test(f));
}

/** Every slide that explains a feature quotes a real line of the plan's own list; every Try-it opens a real screen. */
function problems(slides: TourSlide[], allowed: string[]): string[] {
  const out: string[] = [];
  for (const s of slides) {
    if (s.source !== null && !allowed.includes(s.source)) out.push(`${s.id}: "${s.source}" is not a plan feature`);
    if (s.tryIt && !screenExists(s.tryIt.href)) out.push(`${s.id}: no screen ${s.tryIt.href}`);
  }
  return out;
}

describe("the Pro / Business tour", () => {
  it("only explains features the plan really has (plan-features.ts) and only opens screens that exist", () => {
    expect(problems(tourFor("pro"), list("PRO_FEATURES"))).toEqual([]);
    expect(problems(tourFor("business"), list("BUSINESS_FEATURES"))).toEqual([]);
  });
  it("teeth: a made-up feature or a missing screen is caught", () => {
    const fake: TourSlide = { id: "x", kicker: "", title: "", plain: "", source: "Free money every day", art: "crown", tryIt: { label: "", href: "/nowhere" } };
    expect(problems([fake], list("PRO_FEATURES"))).toHaveLength(2);
  });
  it("opens with the welcome and closes with the finale; every feature slide says what it means in plain words", () => {
    for (const plan of ["pro", "business"] as const) {
      const t = tourFor(plan);
      expect(t[0]?.art).toBe("crown");
      expect(t.at(-1)?.art).toBe("finale");
      for (const s of t) expect(s.plain.length).toBeGreaterThan(40);
    }
    expect(tourFor("business")[0]?.title).toBe("You're Business now");
  });
  it("never sells anything (App Store 3.1.1)", () => {
    const text = JSON.stringify([tourFor("pro"), tourFor("business")]).toLowerCase();
    for (const word of ["upgrade", "buy", "price", "subscribe", "$", "₦"]) expect(text).not.toContain(word);
  });
  it("shows once per plan, and again when the plan changes to another paid plan", () => {
    expect(shouldShowTour("pro", null)).toBe(true);
    expect(shouldShowTour("pro", "pro")).toBe(false);
    expect(shouldShowTour("business", "pro")).toBe(true);
    expect(shouldShowTour("free", null)).toBe(false);
    expect(shouldShowTour(undefined, null)).toBe(false);
  });
  it("the survey's choices are the website's own ids, and an empty answer sends nothing", () => {
    for (const f of [...SURVEY_FEATURES, ...SURVEY_GOALS]) expect(survey).toContain(`id: "${f.id}"`);
    expect(surveyAnswer([], null)).toBeNull();
    expect(surveyAnswer(["no_ads", "made_up", "no_ads"], "hack")).toEqual({ features: ["no_ads"], goal: null, comment: null });
    expect(surveyAnswer([], "fun")).toEqual({ features: [], goal: "fun", comment: null });
  });
  it("counts with a thousands comma", () => {
    expect(countText(1000)).toBe("1,000");
    expect(countText(9999.6)).toBe("10,000");
  });
});
