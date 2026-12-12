// The welcome notebook renders (scripts/art/welcome-notebook.py) → the pictures features/onboarding/welcome-setup.tsx
// imports (served from /_next/static with a content hash). Prints each picture's foot colour: the page colour below
// the picture on a phone taller than 9:20 must match it (welcome-setup.tsx `bg-[#…]`).
//
//   node scripts/art/welcome-notebook-encode.mjs <folder with notebook-day-tall.png and notebook-night-tall.png>
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const [dir] = process.argv.slice(2);
const out = new URL("../../features/onboarding/notebook/", import.meta.url);
mkdirSync(out, { recursive: true });
const p = (u) => decodeURIComponent(u.pathname).replace(/^\/([A-Z]:)/i, "$1");
for (const mood of ["day", "night"]) {
  const src = join(dir, `notebook-${mood}-tall.png`);
  const target = p(new URL(`notebook-${mood}.webp`, out));
  await sharp(src).resize({ width: 1080 }).webp({ quality: 76, effort: 6, smartSubsample: true }).toFile(target);
  const { width, height } = await sharp(src).metadata();
  const foot = await sharp(src).extract({ left: Math.round(width * 0.3), top: height - 8, width: Math.round(width * 0.4), height: 8 }).stats();
  const hex = foot.channels.slice(0, 3).map((c) => Math.round(c.mean).toString(16).padStart(2, "0")).join("");
  console.log(`notebook-${mood}.webp`, Math.round(statSync(target).size / 1024), "KB", "foot #" + hex);
}
