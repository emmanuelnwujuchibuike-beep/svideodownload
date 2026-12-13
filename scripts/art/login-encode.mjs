// The sign-in scene's renders (scripts/art/login-scene.py) → what the page loads:
//   features/auth/scene/scene-<day|night>.webp   the room WITHOUT the logo, 1080 px wide (a CSS background: one theme's loads)
//   features/auth/scene/logo-<day|night>.webp    the logo's square at rest (the loop's first frame)
//   public/media/login/spin-<day|night>.mp4       the logo turning: a seamless loop of only its square, H.264 for
//                                                  every phone (bump SPIN_VERSION in features/auth/login-scene.tsx)
//
//   node scripts/art/login-encode.mjs <folder with plate-<day|night>.png and spin-<day|night>/f-####.png>
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: node scripts/art/login-encode.mjs <folder>");
const p = (u) => decodeURIComponent(u.pathname).replace(/^\/([A-Z]:)/i, "$1");
const scene = new URL("../../features/auth/scene/", import.meta.url);
const media = new URL("../../public/media/login/", import.meta.url);
mkdirSync(scene, { recursive: true });
mkdirSync(media, { recursive: true });
const kb = (f) => Math.round(statSync(f).size / 1024);

for (const mood of ["day", "night"]) {
  // the room WITHOUT the logo (plate): the logo lives only in its square, so it can never show twice
  const out = p(new URL(`scene-${mood}.webp`, scene));
  await sharp(join(dir, `plate-${mood}.png`)).resize({ width: 1080 }).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(out);
  console.log(`scene-${mood}.webp`, kb(out), "KB");
  // the logo's square at rest — the loop's first frame, shown until the loop plays (and instead of it, reduced motion)
  const logo = p(new URL(`logo-${mood}.webp`, scene));
  await sharp(join(dir, `spin-${mood}`, "f-0001.png")).webp({ quality: 80, effort: 6 }).toFile(logo);
  console.log(`logo-${mood}.webp`, kb(logo), "KB");
}
// 160 frames at 40/3 fps = one slow 12-second turn; frame 161 would be frame 1, so the loop has no seam
for (const mood of ["day", "night"]) {
  const out = p(new URL(`spin-${mood}.mp4`, media));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "40/3", "-i", join(dir, `spin-${mood}`, "f-%04d.png"), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1", "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart", "-an", out], { stdio: "inherit" });
  console.log(`spin-${mood}.mp4`, kb(out), "KB");
}
