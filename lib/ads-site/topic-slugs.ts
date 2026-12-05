/**
 * The ad site's keyword pages (owner, 2026-12-05: "add keywords for the ad.frenzsave.com sitemap, affordable and more
 * engaging ad campaigning reaching users globally or any selected location … I need each sitemap to have about 60
 * keywords and pages each" — chose REAL pages, never doorway clones).
 *
 * Only the slugs, so the middleware (lib/ads-site/site.ts → the router) stays small; the words live in ./topics.ts and
 * lib/ads-site/topics.test.ts holds the two lists together.
 */
export const AD_TOPIC_SLUGS = [
  // where your ad shows
  "advertise-in-nigeria",
  "advertise-in-ghana",
  "advertise-in-kenya",
  "advertise-in-south-africa",
  "advertise-in-the-uk",
  "advertise-in-the-usa",
  "advertise-in-india",
  "advertise-in-africa",
  "global-advertising",
  "geo-targeted-ads",
  "city-targeted-ads",
  "local-business-advertising",
  // who it reaches
  "fashion-advertising",
  "beauty-brand-advertising",
  "tech-advertising",
  "gaming-advertising",
  "music-promotion",
  "sports-advertising",
  "food-and-restaurant-advertising",
  "travel-advertising",
  "finance-advertising",
  "education-advertising",
  "entertainment-advertising",
  "church-and-faith-advertising",
  "family-and-parenting-advertising",
  "car-dealer-advertising",
  "movie-promotion",
  "health-and-wellness-advertising",
  // the ad itself
  "video-ads",
  "banner-ads",
  "full-screen-ads",
  "rewarded-video-ads",
  "image-ads",
  "mobile-advertising",
  "short-video-ads",
  "display-advertising",
  // what you want from it
  "affordable-advertising",
  "cheap-online-advertising",
  "small-business-advertising",
  "startup-advertising",
  "app-promotion",
  "website-traffic",
  "brand-awareness",
  "product-launch-advertising",
  "pay-per-view-advertising",
  "cpm-advertising",
  "self-serve-advertising",
  "managed-ad-campaigns",
  "agency-advertising",
  "event-promotion",
  "ecommerce-advertising",
  "online-advertising-platform",
] as const;

export type AdTopicSlug = (typeof AD_TOPIC_SLUGS)[number];

/** The hub that lists every topic page. */
export const AD_TOPICS_HUB = "/solutions";
