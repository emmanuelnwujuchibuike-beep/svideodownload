/**
 * download.frenzsave.com's hero pictures (owner, 2026-12-12: emmanuelstudio's page heroes — a Blender-rendered room,
 * one scene matching what the page is for, the hero's text on top of it). Every page of the site maps to ONE scene:
 * each main page its own, the platform pages and guides by platform, the keyword pages by their topic group (owner
 * chose "main pages + topic groups").
 *
 * The scenes are rendered by scripts/art/download-heroes.py and encoded by scripts/art/download-heroes-encode.mjs into
 * features/download-site/heroes/, which also writes the static imports (features/download-site/hero-images.ts).
 * Pure data — lib/download-site/hero-art.test.ts holds every page to a scene that has its files.
 */

export const DOWNLOAD_HERO_SCENES = [
  "home",
  "guides",
  "tiktok",
  "instagram",
  "snapchat",
  "facebook",
  "posts",
  "pinterest",
  "telegram",
  "video",
  "clipping",
  "devices",
  "formats",
  "everyday",
  "help",
] as const;

export type DownloadHeroScene = (typeof DOWNLOAD_HERO_SCENES)[number];

/** What each scene shows (the alt-free picture's meaning, for the docs and the test's messages). */
export const DOWNLOAD_HERO_SUBJECT: Readonly<Record<DownloadHeroScene, string>> = {
  home: "a phone saving a video on a walnut stand, headphones and instant prints on an oak shelf",
  guides: "an open notebook of numbered steps, a brass pen, a card pinned above",
  tiktok: "a phone on a mini tripod in front of a glowing ring light",
  instagram: "an instant camera on the shelf, prints pegged on a line above",
  snapchat: "a phone showing a Story beside a running hourglass",
  facebook: "a tablet playing a clip on a stand, framed photos beside it",
  posts: "a folded newspaper, a phone playing a post's video, a cup of coffee",
  pinterest: "a cork board of pinned pictures with Frenz-coloured pins",
  telegram: "paper planes, one resting, one flying on a thread, and a phone",
  video: "a clapperboard, a film reel and a film can",
  clipping: "a monitor showing an editing timeline, a game controller, headphones on a peg",
  devices: "a laptop, a tablet and a phone, each saving the same video",
  formats: "a film reel, an audio cassette and photo prints",
  everyday: "headphones on a peg, a cookbook, a dumbbell and a phone playing a video",
  help: "a brass chain ending in a padlock, a key on its own peg",
};

/** The platform pages and guides, by platform. */
const BY_SLUG: Readonly<Record<string, DownloadHeroScene>> = {
  "tiktok-video-downloader": "tiktok",
  "tiktok-downloader-no-watermark": "tiktok",
  "download-multiple-tiktok-videos": "tiktok",
  "save-tiktok-photos": "tiktok",
  "instagram-reels-downloader": "instagram",
  "save-instagram-stories": "instagram",
  "snapchat-story-downloader": "snapchat",
  "save-snapchat-stories": "snapchat",
  "save-snapchat-spotlight": "snapchat",
  "facebook-video-downloader": "facebook",
  "facebook-reels-downloader": "facebook",
  "twitter-video-downloader": "posts",
  "threads-video-downloader": "posts",
  "linkedin-video-downloader": "posts",
  "reddit-video-downloader": "posts",
  "pinterest-video-downloader": "pinterest",
  "telegram-video-downloader": "telegram",
  // a keyword page about one platform wears that platform's scene, not its group's
  "save-videos-from-telegram": "telegram",
  "vimeo-video-downloader": "video",
  "youtube-shorts-downloader": "video",
  "clip-gta-5-gameplay": "clipping",
  "record-screen-video-and-audio": "clipping",
  "save-videos-for-clipping": "clipping",
  "download-videos-for-editing": "clipping",
};

/** The keyword pages' topic groups (lib/download-site/keywords.ts `group`). */
const BY_GROUP: Readonly<Record<string, DownloadHeroScene>> = {
  device: "devices",
  format: "formats",
  use: "everyday",
  help: "help",
};

/**
 * The scene for a page: `"/"` → home, `"/guides"` → guides, a slug (with or without its slash) → its platform's scene,
 * else its keyword group's. Null for a page this map does not know — the test fails on any such page.
 */
export function downloadHeroScene(page: string, group?: string): DownloadHeroScene | null {
  const slug = page.replace(/^\/+|\/+$/g, "");
  if (slug === "") return "home";
  if (slug === "guides") return "guides";
  return BY_SLUG[slug] ?? (group ? (BY_GROUP[group] ?? null) : null);
}

/**
 * A headline set the emmanuelstudio way: the first part bold, the rest light ("What I make," / "ready to order").
 * After a comma that ends a phrase of three words or more ("What I make,"); else before the first joining word after
 * the second word ("TikTok Video Downloader" / "Without Watermark"; "Download videos, photos and audio" / "from any
 * link"); else after any comma or colon; a short headline stays whole and bold.
 */
export function splitHeadline(title: string): { bold: string; light: string } {
  const t = title.trim();
  const words = t.split(/\s+/);
  const comma = t.indexOf(",");
  const commaWords = comma > 0 ? t.slice(0, comma).split(/\s+/).length : 0;
  if (comma > 0 && comma < t.length - 1 && commaWords >= 3) return { bold: t.slice(0, comma + 1), light: t.slice(comma + 1).trim() };
  const JOIN = new Set(["from", "without", "with", "in", "on", "for", "to", "as", "into", "—", "–", "that", "by"]);
  for (let i = 2; i < words.length - 1; i++) {
    if (JOIN.has(words[i]!.toLowerCase())) return { bold: words.slice(0, i).join(" "), light: words.slice(i).join(" ") };
  }
  if (comma > 0 && comma < t.length - 1) return { bold: t.slice(0, comma + 1), light: t.slice(comma + 1).trim() };
  const colon = t.indexOf(": ");
  if (colon > 0) return { bold: t.slice(0, colon + 1), light: t.slice(colon + 2) };
  return { bold: t, light: "" };
}
