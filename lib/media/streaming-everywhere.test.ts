import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner 2026-10-31: "use streaming for the publish, feed and reels, AI reels" (and "also from the Download that says
 * publish to everyone"), "play through streaming but not reduce the quality when they watch it".
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const PUBLISH_PATHS: Record<string, RegExp> = {
  "app/api/reels/route.ts": /after\(\(\) => ingestPostToStream\(postId\)/,
  "app/api/posts/route.ts": /after\(\(\) => ingestPostToStream\(result\.id\)/,
  // the Download → publish to everyone store step, and AI Reels
  "server/services/store-media-service.ts": /copyToStream\(mediaUrl, uid\)/,
  "lib/ai/reels/publish.ts": /copyToStream\(mediaUrl, userId\)/,
};

export function streamingProblems(files: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [path, re] of Object.entries(PUBLISH_PATHS)) if (!re.test(files[path] ?? "")) out.push(`${path} doesn't send its video to Stream`);
  const hls = files["lib/media/hls.ts"] ?? "";
  if (!/capLevelToPlayerSize: false/.test(hls)) out.push("hls.js caps quality to the player's size");
  if (!/hls\.startLevel = top;/.test(hls)) out.push("hls.js doesn't start on the top rung");
  if (!/clientBandwidthHint=\$\{START_BANDWIDTH_HINT_MBPS\}/.test(files["lib/media/stream.ts"] ?? "")) out.push("Safari starts on a low rung");
  const stream = files["lib/media/stream.ts"] ?? "";
  const copy = stream.slice(stream.indexOf("export async function copyToStream("), stream.indexOf("copyAdVideoToStream"));
  if (/if \(!res\.ok\) return null;/.test(copy) || !/console\.warn\("\[stream\] copy refused"/.test(copy)) out.push("a Stream refusal is swallowed");
  return out;
}

const FILES = Object.fromEntries(
  [...Object.keys(PUBLISH_PATHS), "lib/media/hls.ts", "lib/media/stream.ts"].map((p) => [p, read(p)]),
);

describe("every published video streams, at the top quality the connection carries", () => {
  it("publishes, the Download publish and AI Reels all reach Stream; playback starts high and uncapped", () => {
    expect(streamingProblems(FILES)).toEqual([]);
  });

  it("has teeth", () => {
    expect(streamingProblems({ ...FILES, "app/api/reels/route.ts": "export {}" })).toContain("app/api/reels/route.ts doesn't send its video to Stream");
    expect(streamingProblems({ ...FILES, "lib/media/hls.ts": FILES["lib/media/hls.ts"]!.replace("capLevelToPlayerSize: false", "capLevelToPlayerSize: true") })).toContain(
      "hls.js caps quality to the player's size",
    );
  });
});
