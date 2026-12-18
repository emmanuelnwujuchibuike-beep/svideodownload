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

/** Every multi-line `run: |` script in a workflow, de-indented. */
export const runScripts = (wf: string): string[] => {
  const lines = wf.split("\n");
  const out: string[] = [];
  lines.forEach((line, i) => {
    const m = line.match(/^(\s*)(?:- )?run: \|\s*$/);
    if (!m) return;
    const body: string[] = [];
    let indent = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j]!;
      if (l.trim() === "") {
        body.push("");
        continue;
      }
      const ind = l.length - l.trimStart().length;
      if (indent < 0) indent = ind;
      if (ind < indent || ind <= m[1]!.length) break;
      body.push(l.slice(indent));
    }
    out.push(body.join("\n"));
  });
  return out;
};

describe("the release scripts are valid shell", () => {
  it("every step parses (a stray `done` failed a release after the builds finished)", async () => {
    const { execFileSync } = await import("node:child_process");
    const parses = (script: string) => {
      try {
        execFileSync("bash", ["-n"], { input: script, stdio: ["pipe", "ignore", "ignore"] });
        return true;
      } catch {
        return false;
      }
    };
    const scripts = runScripts(workflow);
    expect(scripts.length).toBeGreaterThan(3);
    for (const s of scripts) expect(parses(s), s.slice(0, 200)).toBe(true);
    // teeth: the same check catches the broken shape
    expect(parses("for i in 1; do\n  echo $i\ndone\n  echo x\ndone")).toBe(false);
  });
});
