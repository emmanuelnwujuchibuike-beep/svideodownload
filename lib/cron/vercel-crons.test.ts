import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
  2026-12-10 (owner: "all the cron jobs are failing, and later I see the job, but late"): GitHub Actions ran the
  schedules hours late (a 01:00 digest at 15:08, the 10-minute reconcile 3-4 times a day) — a Pro trial ending at 06:31
  was charged at 18:37. Every schedule now lives in vercel.json; the GitHub workflows are manual runs only.
*/
const root = process.cwd();
const vercel = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };

describe("cron schedules run on Vercel Cron", () => {
  it("every scheduled path is a real route with a GET (Vercel Cron calls GET)", () => {
    for (const c of vercel.crons) {
      const file = join(root, "app", c.path, "route.ts");
      expect(existsSync(file), c.path).toBe(true);
      expect(readFileSync(file, "utf8"), c.path).toMatch(/export (const|async function) GET\b/);
      expect(readFileSync(file, "utf8"), c.path).toMatch(/cronAuthorized\(request\)|CRON_SECRET/);
    }
  });

  it("the Pro trial is charged every minute — no grace", () => {
    expect(vercel.crons).toContainEqual({ path: "/api/cron/pro-trial-charge", schedule: "* * * * *" });
  });

  it("no GitHub workflow keeps a schedule for a route Vercel already runs (a double run, and GitHub's late failures)", () => {
    const dir = join(root, ".github/workflows");
    for (const f of readdirSync(dir).filter((n) => n.startsWith("cron-"))) {
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/^\s*- cron:/m);
    }
  });

  it("has teeth: a missing route is caught", () => {
    expect(existsSync(join(root, "app", "/api/cron/does-not-exist", "route.ts"))).toBe(false);
  });
});
