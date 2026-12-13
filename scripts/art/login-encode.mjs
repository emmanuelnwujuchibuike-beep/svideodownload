// The sign-in scene's renders (scripts/art/login-scene.py) → what the page loads:
//   features/auth/scene/scene-<day|night>.webp   the whole room WITH the standing logo, 1080 px wide (a CSS background:
//                                                 only the visitor's theme loads)
// 2026-12-13: the logo stands still (owner), so there is no turning loop and no separate logo square any more.
//
//   node scripts/art/login-encode.mjs <folder with scene-<day|night>.png>
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: node scripts/art/login-encode.mjs <folder>");
const p = (u) => decodeURIComponent(u.pathname).replace(/^\/([A-Z]:)/i, "$1");
const scene = new URL("../../features/auth/scene/", import.meta.url);
mkdirSync(scene, { recursive: true });
const kb = (f) => Math.round(statSync(f).size / 1024);

for (const mood of ["day", "night"]) {
  const out = p(new URL(`scene-${mood}.webp`, scene));
  await sharp(join(dir, `scene-${mood}.png`)).resize({ width: 1080 }).webp({ quality: 80, effort: 6, smartSubsample: true }).toFile(out);
  console.log(`scene-${mood}.webp`, kb(out), "KB");
}
