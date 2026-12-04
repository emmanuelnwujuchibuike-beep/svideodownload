/**
 * Ads that follow what a visitor saves (owner, 2026-12-03: "users see ads according to what they download — they see ads
 * normally but more ads from the similar things they save, like fashion, life, tech … the link should be scanned with the
 * link caption, hashtags … for accuracy, but it doesn't mean other ads should not reach them … not just video but image
 * ads too").
 *
 *   · a SAVE is read for topics from its link (host and path words), its caption/title and its hashtags
 *     (`topicsOfSave`) and added to a small per-device profile in localStorage — decaying by half every 14 days, so
 *     today's interests count more than last month's. Nothing leaves the device: no request, no table.
 *   · an AD is read for topics on the server, from its headline, description, brand and link (`topicsOfAd`), and the
 *     topics ride on the shared payload (`EligibleAd.tp`) — same for everyone, still CDN-cached.
 *   · the full-screen and reward moments pick a matching ad MORE OFTEN (`MATCH_SHARE` of picks), and every other ad keeps
 *     its turns in the rest; banners and Apps Studio put matching ads first. No match, or no history: unchanged.
 *
 * Words only. A video's cover picture is not read: that would need an image model on every save (cost, heat and
 * privacy), which the owner's hard laws rule out; captions and hashtags carry the same signal for almost every post.
 *
 * Pure apart from the localStorage helpers (guarded for the server). Imported by the browser and the serving engine.
 */

import { INTERESTS_KEY, readInterests } from "./interests-match";

export const INTEREST_TOPICS = {
  fashion: ["fashion", "style", "outfit", "ootd", "dress", "dresses", "wear", "clothing", "clothes", "shoes", "sneakers", "bag", "bags", "jewelry", "jewellery", "fashionista", "streetwear", "ankara", "lace", "boutique", "tailor", "model", "runway", "slay", "drip", "hairstyle", "wig", "wigs"],
  beauty: ["beauty", "makeup", "skincare", "skin", "glow", "lipstick", "nails", "lashes", "cosmetics", "grwm", "perfume", "fragrance", "spa", "salon", "haircare"],
  tech: ["tech", "technology", "phone", "iphone", "android", "samsung", "laptop", "computer", "gadget", "gadgets", "software", "coding", "code", "programming", "developer", "ai", "chatgpt", "robot", "unboxing", "pc", "crypto", "bitcoin", "web3", "startup"],
  gaming: ["gaming", "game", "games", "gamer", "playstation", "ps5", "xbox", "nintendo", "fortnite", "minecraft", "fifa", "eafc", "codm", "pubg", "freefire", "esports", "twitch", "roblox"],
  music: ["music", "song", "songs", "afrobeats", "afrobeat", "amapiano", "hiphop", "rap", "rapper", "singer", "singing", "dj", "beat", "beats", "lyrics", "concert", "album", "dance", "dancing", "dancer", "choreography"],
  sports: ["football", "soccer", "sport", "sports", "goal", "goals", "messi", "ronaldo", "premierleague", "nba", "basketball", "boxing", "ufc", "fitness", "gym", "workout", "athlete", "highlights", "betting"],
  food: ["food", "recipe", "recipes", "cooking", "cook", "chef", "kitchen", "jollof", "restaurant", "foodie", "baking", "cake", "snack", "eat", "eating", "mukbang", "drink", "drinks", "coffee"],
  travel: ["travel", "trip", "vacation", "holiday", "hotel", "flight", "visa", "tour", "tourism", "beach", "explore", "adventure", "airbnb", "abroad", "japa"],
  money: ["money", "business", "finance", "invest", "investing", "investment", "stocks", "trading", "forex", "entrepreneur", "hustle", "income", "sidehustle", "marketing", "sales", "realestate", "loan", "bank", "savings"],
  education: ["learn", "learning", "education", "school", "student", "students", "study", "exam", "university", "course", "tutorial", "howto", "tips", "lesson", "english", "science", "history"],
  comedy: ["comedy", "funny", "skit", "skits", "joke", "jokes", "prank", "meme", "memes", "lol", "laugh", "humor", "humour"],
  faith: ["church", "god", "jesus", "prayer", "gospel", "worship", "sermon", "bible", "islam", "quran", "muslim", "christian", "faith", "devotional"],
  family: ["baby", "babies", "kids", "kid", "mom", "mum", "dad", "parenting", "family", "wedding", "couple", "relationship", "marriage"],
  cars: ["car", "cars", "auto", "vehicle", "driving", "motor", "bike", "toyota", "benz", "mercedes", "lexus", "bmw", "tesla", "racing"],
  movies: ["movie", "movies", "film", "films", "series", "nollywood", "netflix", "trailer", "anime", "cartoon", "drama", "actor", "actress", "cinema", "episode"],
  health: ["health", "healthy", "diet", "weightloss", "nutrition", "doctor", "medical", "wellness", "mentalhealth", "yoga", "pharmacy"],
} as const satisfies Record<string, readonly string[]>;

export type InterestTopic = keyof typeof INTEREST_TOPICS;
export const TOPIC_LIST = Object.keys(INTEREST_TOPICS) as InterestTopic[];

const WORD_TO_TOPIC: ReadonlyMap<string, InterestTopic> = new Map(
  TOPIC_LIST.flatMap((t) => (INTEREST_TOPICS[t] as readonly string[]).map((w) => [w, t] as const)),
);

/** The words of a text: hashtags lose their #, camel/snake/kebab pieces are split, all lower-case. */
export function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[^\p{L}\p{N}#_-]+/u)) {
    if (!raw) continue;
    const tag = raw.replace(/^#+/, "");
    // a hashtag is often several words run together (#fashionstyle): keep it whole AND in its pieces
    out.push(tag.toLowerCase());
    for (const piece of tag.split(/[_-]|(?<=[a-z])(?=[A-Z])/)) if (piece && piece.length > 1) out.push(piece.toLowerCase());
  }
  return out;
}

/** Topics found in a text, by how many times each is named. */
export function topicsOfText(text: string): Partial<Record<InterestTopic, number>> {
  const hits: Partial<Record<InterestTopic, number>> = {};
  for (const w of wordsOf(text)) {
    let t = WORD_TO_TOPIC.get(w);
    // a run-together hashtag (#fashionweek, #techreview): the first topic word it starts with
    if (!t && w.length > 5) {
      for (const [word, topic] of WORD_TO_TOPIC) {
        if (word.length >= 4 && w.startsWith(word)) {
          t = topic;
          break;
        }
      }
    }
    if (t) hits[t] = (hits[t] ?? 0) + 1;
  }
  return hits;
}

function linkText(url: string | null | undefined): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    // the host's own words (shop.fashionhub.ng) and the path's (/@stylebyada/video/…, /reel/…, ?tag=…)
    return `${u.hostname.replace(/^www\./, "").split(".").slice(0, -1).join(" ")} ${decodeURIComponent(u.pathname)} ${[...u.searchParams.values()].join(" ")}`;
  } catch {
    return "";
  }
}

/** A save: its link, its caption or title (hashtags included), and the account it came from. */
export function topicsOfSave(input: { url?: string | null; title?: string | null; caption?: string | null; creator?: string | null }): InterestTopic[] {
  const hits = topicsOfText([linkText(input.url), input.title ?? "", input.caption ?? "", input.creator ?? ""].join(" "));
  return (Object.keys(hits) as InterestTopic[]).sort((a, b) => (hits[b] ?? 0) - (hits[a] ?? 0)).slice(0, 3);
}

/** An ad: its headline, description, brand and link — at most 3 topics, strongest first. */
export function topicsOfAd(input: { headline?: string | null; body?: string | null; sponsor?: string | null; url?: string | null }): InterestTopic[] {
  const hits = topicsOfText([input.headline ?? "", input.body ?? "", input.sponsor ?? "", linkText(input.url)].join(" "));
  return (Object.keys(hits) as InterestTopic[]).sort((a, b) => (hits[b] ?? 0) - (hits[a] ?? 0)).slice(0, 3);
}

export { byInterest, interestPool, INTEREST_HALF_LIFE_DAYS, INTERESTS_KEY, interestScore, MATCH_SHARE, readInterests, type InterestProfile } from "./interests-match";

/** Add one save to the profile. Never throws: a full or blocked storage just means no profile. */
export function recordSaveInterest(input: Parameters<typeof topicsOfSave>[0], now: number = Date.now()): InterestTopic[] {
  const topics = topicsOfSave(input);
  if (!topics.length) return topics;
  const next = readInterests(now);
  // the strongest topic of the save weighs 1, the others less
  topics.forEach((t, i) => {
    next[t] = Math.min(50, (next[t] ?? 0) + (i === 0 ? 1 : 0.5));
  });
  try {
    localStorage.setItem(INTERESTS_KEY, JSON.stringify({ v: 1, at: now, t: next }));
  } catch {
    /* private mode */
  }
  return topics;
}

