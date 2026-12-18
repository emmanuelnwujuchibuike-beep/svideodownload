import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/* Owner 2026-12-18: "make all updates build on all — App Store and Play Store — so one doesn't lag behind". */
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const workflow = read("../../.github/workflows/mobile-preview.yml");
const app = JSON.parse(read("app.json")).expo as { runtimeVersion: { policy: string }; updates?: { url: string }; extra: { eas: { projectId: string } } };
const eas = JSON.parse(read("eas.json")) as { build: Record<string, { channel?: string }> };

/** Problems with the release pipeline: a build that would be left behind, or an update that could crash one. */
export const releaseProblems = (wf: string, runtimePolicy: string, channels: string[]): string[] => {
  const out: string[] = [];
  for (const c of channels) if (!new RegExp(`eas update --branch ${c}\\b`).test(wf)) out.push(`no update for ${c}`);
  if (runtimePolicy !== "fingerprint") out.push("updates not matched to the native layer");
  if (!/want android preview/.test(wf) || !/want android production/.test(wf) || !/want ios production/.test(wf)) out.push("a store build is never rebuilt");
  if (!/--runtime-version "\$rv"/.test(wf)) out.push("rebuilds without checking for an existing build");
  return out;
};

describe("every build stays up to date", () => {
  it("each build channel gets every update, matched to its native layer; native changes rebuild every store", () => {
    const channels = Object.values(eas.build).map((b) => b.channel!).filter(Boolean);
    expect(channels.sort()).toEqual(["preview", "production"]);
    expect(releaseProblems(workflow, app.runtimeVersion.policy, channels)).toEqual([]);
  });
  it("updates come from this project", () => {
    expect(app.updates?.url).toBe(`https://u.expo.dev/${app.extra.eas.projectId}`);
  });
  it("the store key is never committed or uploaded with a build", () => {
    expect(read(".gitignore")).toMatch(/^google-service-account\.json$/m);
  });
  it("each new build's download link is printed when it finishes (owner: \"I want to see the new build\")", () => {
    expect(workflow).toMatch(/--no-wait --json/);
    expect(workflow).toMatch(/eas build:list --limit 30 --json --non-interactive/);
    expect(workflow).toMatch(/applicationArchiveUrl/);
  });
  it("the check has teeth", () => {
    expect(releaseProblems("eas update --branch preview", "appVersion", ["preview", "production"])).toEqual([
      "no update for production",
      "updates not matched to the native layer",
      "a store build is never rebuilt",
      "rebuilds without checking for an existing build",
    ]);
  });
});
