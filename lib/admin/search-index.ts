import { ADMIN_SECTIONS } from "./sections";

/**
 * What admin search can find — the PURE half.
 *
 * 🔴 No React, no Supabase, no I/O. The search box is a client component and
 * the guard test imports this directly.
 *
 * ── Why sections alone were not enough ───────────────────────────────────
 * Owner, 2026-09-02, hunting for the VAST start-ad toggle: "how do i turn of
 * enableon download ? i cant find it".
 *
 * It was there the whole time — Monetization → VAST interstitial → "Show when a
 * download STARTS". The reason it could not be found is that operators search
 * for the thing they want to change, and the dashboard only had 32 SECTION
 * names to match against. Nobody guesses which of "Revenue", "Ad placements" or
 * "Config" owns a particular switch.
 *
 * So this indexes CONTROLS, not just screens. Each entry carries the words a
 * person would actually type — including the internal setting key, because
 * somebody reading a commit message or a support reply will paste that.
 *
 * ── The honesty rule for this file ──────────────────────────────────────
 * Every entry must point at a control that REALLY EXISTS, in the section named.
 * A search result that leads nowhere is worse than no result: it costs the
 * operator the hunt AND their trust in the box. `search-index.test.ts` asserts
 * every `section` resolves to a real admin section; it cannot assert the
 * control exists, so that part is on whoever adds an entry.
 */

export interface AdminSearchEntry {
  /** Stable id, used as a React key. */
  id: string;
  /** What the operator sees in the results list. */
  label: string;
  /** The admin section id this lives in — must exist in ADMIN_SECTIONS. */
  section: string;
  /** Where inside the section, in the words the UI actually uses. */
  hint: string;
  /** the tab inside the section (an AdminSubsections group id) the search opens directly — owner 2026-12-04 */
  tab?: string;
  /**
   * Extra search terms: synonyms, the internal setting key, and the phrasing
   * somebody would use if they did not know our label.
   */
  keywords: string[];
}

/**
 * Individual controls worth finding directly.
 *
 * Deliberately NOT exhaustive — an index that tries to list every field goes
 * stale silently, and a wrong pointer is worse than a missing one. These are the
 * ones operators actually hunt for: the ad switches, the money settings and the
 * things that change what visitors see.
 */
export const ADMIN_SETTING_ENTRIES: AdminSearchEntry[] = [
  /* ── 2026-12-03/04: the new switches (owner: "the newly fixed admin switches are hard to find") ── */
  {
    id: "landing.downloadCount",
    label: "Download count — Sample ×10 switch",
    section: "landing",
    tab: "download-count",
    hint: "Landing → Download count",
    keywords: ["download count", "total downloads", "sample", "10x", "x10", "multiplier", "test figures", "paste box count", "downloads counter"],
  },
  {
    id: "activity.downloadSites",
    label: "Download sites — frenzsave.com vs download.frenzsave.com (1h, 6h, 12h, 24h)",
    section: "activity",
    tab: "download-sites",
    hint: "Activity → Download sites",
    keywords: ["download site", "download.frenzsave.com", "compare", "comparison", "1 hour", "6 hours", "12 hours", "24 hours", "where downloads come from", "site"],
  },
  {
    id: "ads.monthlyUsers",
    label: "Monthly users (\"Over ___ users monthly\" on ad.frenzsave.com)",
    section: "ads",
    tab: "monthly-users",
    hint: "Ads → Monthly users",
    keywords: ["monthly users", "users monthly", "audience", "reach", "visitors", "ad site", "advertise", "over users"],
  },
  {
    id: "landing.heroVideos",
    label: "Hero videos (the two videos at the top of the landing, Download page and Frenz AI)",
    section: "landing",
    tab: "hero-videos",
    hint: "Landing → Hero videos",
    keywords: ["hero video", "hero videos", "showreel", "slideshow", "cinematic", "upload video", "poster", "landing video", "background video"],
  },
  {
    id: "landing.studioLinks",
    label: "Studio links (the team's apps in Apps Studio)",
    section: "landing",
    tab: "studio-links",
    hint: "Landing → Studio links",
    keywords: ["studio", "apps studio", "more from frenz studio", "our apps", "converteasy", "studio links"],
  },
  {
    id: "landing.settings",
    label: "Landing settings",
    section: "landing",
    tab: "landing-settings",
    hint: "Landing → Landing settings",
    keywords: ["landing", "service notice", "home page", "hero"],
  },
  {
    id: "ads.enquiries",
    label: "Ad enquiries (ad.frenzsave.com)",
    section: "ads",
    tab: "enquiries",
    hint: "Ads → Ad enquiries",
    keywords: ["enquiries", "applications", "leads", "managed campaign"],
  },
  {
    id: "ads.appsStudio",
    label: "Apps Studio ad slot — price, spots, Studio-full discount",
    section: "ads",
    tab: "apps-studio",
    hint: "Ads → Apps Studio",
    keywords: ["apps studio", "studio ad", "studio price", "studio slot", "studio full", "all slots discount", "5 spots", "website only ad"],
  },
  {
    id: "ads.discount",
    label: "Ad discount (all slots)",
    section: "ads",
    tab: "discount",
    hint: "Ads → Discount",
    keywords: ["discount", "ad discount", "promotion", "percent off", "50% off", "sale"],
  },
  {
    id: "ads.campaigns",
    label: "Ad campaigns — Dashboard sample data ×10",
    section: "ads",
    tab: "campaigns",
    hint: "Ads → Campaigns → each campaign card",
    keywords: ["campaigns", "sample data", "10x", "x10", "multiplier", "stats boost", "test publish", "pause campaign", "approve ad"],
  },
  /* ── Streaming backfill (owner, 2026-10-31: couldn't find it) ── */
  {
    id: "media.streamBackfill",
    label: "Send videos to streaming (backfill)",
    section: "media",
    hint: "Insight → Media → “Send videos to streaming” (top of the panel)",
    keywords: ["stream", "streaming", "backfill", "cloudflare stream", "hls", "stream_uid", "send videos", "old videos", "reels quality", "feed video"],
  },
  /* ── 0317/0318: the Exclusive affiliate programme (separate from AI affiliates in Rewards) ── */
  {
    id: "exclusiveAffiliates.applications",
    label: "Exclusive affiliate applications",
    section: "exclusive-affiliates",
    hint: "Monetization → Exclusive affiliates → Applications (pending first)",
    keywords: ["exclusive affiliate", "affiliate application", "approve affiliate", "referral", "sub affiliate", "commission", "suspend affiliate"],
  },
  {
    id: "exclusiveAffiliates.settings",
    label: "Exclusive affiliate commission rules",
    section: "exclusive-affiliates",
    hint: "Monetization → Exclusive affiliates → Programme settings",
    keywords: ["commission rate", "affiliate rate", "attribution window", "commission hold", "renewal commission", "payout threshold", "exclusive affiliate settings"],
  },
  /* ── The VAST interstitial: the exact controls that prompted this ── */
  {
    id: "vast.enabledOnDownload",
    label: "Show an ad when a download STARTS",
    section: "monetization",
    hint: "Monetization → VAST interstitial → “Show when a download STARTS”",
    keywords: ["enabledOnDownload", "vast", "download start", "start ad", "interstitial", "video ad", "turn off ad"],
  },
  {
    id: "vast.enabledOnDownloadComplete",
    label: "Show an ad when a download COMPLETES",
    section: "monetization",
    hint: "Monetization → VAST interstitial → “Show when a download COMPLETES”",
    keywords: ["enabledOnDownloadComplete", "vast", "download complete", "completion ad", "interstitial"],
  },
  {
    id: "vast.enabled",
    label: "VAST interstitial master switch",
    section: "monetization",
    hint: "Monetization → VAST interstitial",
    keywords: ["vast", "video ad", "interstitial", "master switch", "disable ads"],
  },
  {
    id: "vast.skipAfterSeconds",
    label: "Seconds before an ad can be skipped",
    section: "monetization",
    hint: "Monetization → VAST interstitial → “Allow skip / close”",
    keywords: ["skipAfterSeconds", "skip", "countdown", "how long", "seconds", "close ad"],
  },
  {
    id: "vast.cooldownMs",
    label: "Minimum gap between two interstitials",
    section: "monetization",
    hint: "Monetization → VAST interstitial → cooldown",
    keywords: ["cooldownMs", "cooldown", "frequency", "too many ads", "gap", "how often"],
  },

  /* ── Networks ── */
  {
    id: "adsense",
    label: "Google AdSense publisher ID",
    section: "monetization",
    hint: "Monetization → AdSense",
    keywords: ["adsense", "google", "ca-pub", "publisher id", "auto ads", "approval"],
  },
  {
    id: "monetag",
    label: "Monetag",
    section: "monetization",
    hint: "Monetization → Monetag",
    keywords: ["monetag", "network", "push", "popunder"],
  },
  {
    id: "popunder",
    label: "Pop-under / OnClick units",
    section: "monetization",
    hint: "Monetization → pop-under switch",
    keywords: ["popunder", "pop under", "onclick", "click hijack", "popup"],
  },
  {
    id: "reward-networks",
    label: "Which ad network pays for each reward moment",
    section: "monetization",
    hint: "Monetization → Reward networks",
    keywords: ["reward", "offerium", "gpt", "rewarded", "batch", "hd download", "wallpaper", "gate"],
  },
  {
    id: "cpm",
    label: "Estimated CPM used for the revenue projection",
    section: "monetization",
    hint: "Revenue → CPM estimate",
    keywords: ["cpm", "revenue", "estimate", "projection", "rate", "earnings"],
  },

  /* ── Placements ── */
  {
    id: "ad-zones",
    label: "Ad placements — every slot and what fills it",
    section: "ads",
    hint: "Ad placements",
    keywords: ["zone", "slot", "placement", "banner", "creative", "ad row", "where ads show"],
  },

  /* ── Money ── */
  {
    id: "pricing",
    label: "Plan prices and currencies",
    section: "pricing",
    hint: "Pricing & plans",
    keywords: ["price", "pricing", "plan", "pro", "business", "currency", "paystack", "flutterwave", "webhook", "subscription"],
  },
  {
    id: "download-limits",
    label: "Download limits — anonymous, signed-in, by country, per plan",
    section: "download-limits",
    hint: "Download limits",
    keywords: ["limit", "download limit", "quota", "daily", "anonymous", "guest", "signed in", "country", "region", "free plan", "cap"],
  },
  {
    id: "app-saves",
    label: "App saves & ads — free saves per month in the app, reward ad, AdMob",
    section: "app-saves",
    hint: "App saves & ads",
    keywords: ["app", "ios", "android", "iphone", "mobile", "save", "monthly", "month", "limit", "reward", "rewarded", "ad", "admob", "campaign"],
  },
  {
    id: "multi-link-limits",
    label: "Multi-Link limits — Multi-Links per day and links per Multi-Link, by country",
    section: "multi-link-limits",
    hint: "Multi-Link limits",
    keywords: ["multi-link", "multiple links", "sources", "links at once", "anonymous", "signed in", "country", "region"],
  },
  {
    id: "batch-limits",
    label: "Batch limits — items per download for Free, Pro and Business",
    section: "batch-limits",
    hint: "Batch limits",
    keywords: ["batch", "batch limit", "items", "20 at once", "carousel", "story", "select all", "free", "pro", "business"],
  },
  {
    id: "pro-trial",
    label: "Pro free trial — duration, the ₦200 card check, trial counts",
    section: "pricing",
    hint: "Pricing & plans → Pro free trial",
    keywords: ["trial", "free trial", "pro trial", "card check", "verification fee", "200", "trial duration"],
  },

  {
    id: "frenz-coin",
    label: "Frenz Coin — settings, withdrawals, corrections, reversals",
    section: "frenz-coin",
    hint: "Wallet → Frenz Coin Wallet",
    keywords: ["coin", "frenz coin", "wallet", "withdrawal", "payout", "naira rate", "exchange rate", "transfer fee", "correction", "refund", "chargeback", "deposit hold", "admin alerts"],
  },
  {
    id: "digital-services",
    label: "Digital Services — supplier finance, products, orders, financial overview",
    section: "digital-services",
    hint: "Wallet → Digital Services",
    keywords: ["gift card", "gift cards", "digital code", "store", "supplier", "aphro gift", "dt one", "top-up", "supplier balance", "bachs balance", "liabilities", "marketplace", "orders"],
  },

  /* ── Content and visitors ── */
  {
    id: "landing",
    label: "Landing page content",
    section: "landing",
    hint: "Landing editor",
    keywords: ["landing", "homepage", "hero", "headline", "front page"],
  },
  /*
    ── 🔴 FRENZ AI, FINDABLE BY WHAT AN OPERATOR ACTUALLY TYPES ──────────────

    The section moved out of "Landing page" into its own Products workspace,
    and a section that exists in the nav but not here is half-reachable — the
    palette is how anybody finds a control they cannot remember the home of.

    Three entries rather than one, because these are three different errands.
    Somebody hunting the price does not think "Frenz AI settings"; they think
    "price". The keywords carry the words people reach for under pressure —
    "cost", "charge", "credit", "topup", "balance", "limit" — rather than the
    labels the panel happens to use.
  */
  {
    id: "ai-settings",
    label: "Frenz AI access and allowances",
    section: "ai",
    hint: "Frenz AI → access",
    keywords: ["ai", "frenz ai", "allowance", "limit", "daily", "weekly", "free", "credits", "character replace", "lip sync", "per second"],
  },
  {
    id: "ai-pricing",
    label: "AI price per video, currency and minimum top-up",
    section: "ai",
    hint: "Frenz AI → pricing",
    keywords: ["price", "cost", "charge", "currency", "topup", "top up", "deposit", "balance", "paystack", "ai"],
  },
  {
    id: "ai-health",
    label: "AI job health — runs, failures, unnotified results",
    section: "ai",
    hint: "Frenz AI → health",
    keywords: ["ai health", "jobs", "failed", "queue", "stuck", "notification", "propainter", "replicate"],
  },
  {
    id: "campaigns",
    label: "Push and email campaigns",
    section: "campaigns",
    hint: "Campaigns",
    keywords: ["campaign", "push", "email", "marketing", "come back", "welcome", "reminder", "broadcast"],
  },
  {
    id: "announcement",
    label: "Site-wide announcement bar",
    section: "notifications",
    hint: "Notifications → announcement",
    keywords: ["announcement", "banner", "notice", "top bar", "message"],
  },
  {
    id: "platform-status",
    label: "Turn a platform on or off",
    section: "platform-status",
    hint: "Platform status",
    keywords: ["platform", "tiktok", "instagram", "disable", "maintenance", "broken", "off"],
  },
  {
    id: "trending",
    label: "Trending and momentum weights",
    section: "trending",
    hint: "Trending",
    keywords: ["trending", "momentum", "ranking", "hot score", "feed order", "recompute"],
  },
  {
    id: "broadcast",
    label: "Send a message to members",
    section: "broadcast",
    hint: "Broadcast message",
    keywords: ["broadcast", "announcement", "message", "push", "notify", "send to all", "free", "pro", "business", "in page"],
  },
  {
    id: "flags",
    label: "Feature flags",
    section: "flags",
    hint: "Feature flags",
    keywords: ["flag", "feature", "toggle", "rollout", "enable", "disable"],
  },
  {
    id: "people",
    label: "Signed-in members and their activity",
    section: "people",
    hint: "Signed-in members",
    keywords: ["user", "users", "member", "members", "signed in", "logged in", "online", "active", "who", "activity", "session", "sessions", "people"],
  },
  {
    id: "moderation",
    label: "Reported content queue",
    section: "moderation",
    hint: "Moderation",
    keywords: ["report", "moderation", "abuse", "takedown", "flagged", "review"],
  },
  {
    id: "verification",
    label: "Verification requests",
    section: "verification",
    hint: "Verification",
    keywords: ["verify", "verified", "badge", "tick", "request", "approve"],
  },
  {
    id: "subscribers",
    label: "Members and their plans",
    section: "subscribers",
    hint: "Subscribers",
    keywords: ["user", "member", "subscriber", "account", "plan", "upgrade", "admin"],
  },
];

export interface AdminSearchResult extends AdminSearchEntry {
  /** Lower is better. Exposed so the UI can show sections and settings apart. */
  score: number;
  kind: "section" | "setting";
}

/** Sections, expressed in the same shape so one index covers both. */
function sectionEntries(): AdminSearchEntry[] {
  return ADMIN_SECTIONS.map((s) => ({
    id: `section:${s.id}`,
    label: s.label,
    section: s.id,
    hint: s.blurb,
    keywords: [s.id, s.category],
  }));
}

function norm(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Rank entries against a query.
 *
 * Scoring is intentionally simple and explainable — an exact label match beats a
 * label prefix, which beats a keyword hit, which beats a hint hit. Anything
 * cleverer becomes impossible to predict, and an operator who cannot predict
 * their own search box stops using it.
 *
 * Settings outrank sections at equal score, because somebody typing a specific
 * phrase wants the control, not the screen that contains it.
 */
export function searchAdmin(query: string, limit = 12): AdminSearchResult[] {
  const q = norm(query);
  if (q.length < 2) return [];

  const all: { entry: AdminSearchEntry; kind: "section" | "setting" }[] = [
    ...ADMIN_SETTING_ENTRIES.map((entry) => ({ entry, kind: "setting" as const })),
    ...sectionEntries().map((entry) => ({ entry, kind: "section" as const })),
  ];

  const scored: AdminSearchResult[] = [];
  for (const { entry, kind } of all) {
    const label = norm(entry.label);
    const hint = norm(entry.hint);
    const keys = entry.keywords.map(norm);

    let score: number | null = null;
    if (label === q) score = 0;
    else if (label.startsWith(q)) score = 1;
    else if (keys.some((k) => k === q)) score = 2;
    else if (label.includes(q)) score = 3;
    else if (keys.some((k) => k.includes(q))) score = 4;
    else if (hint.includes(q)) score = 5;
    else {
      /*
        Word by word, like the Add Friends search (owner 2026-12-04): every word typed starts some word of the label, its
        keywords or where it lives — in any order ("sample download", "studio price", "disc ad").
      */
      const words = q.split(" ").filter(Boolean);
      const hayWords = [label, hint, ...keys].join(" ").split(" ");
      if (words.length && words.every((w) => hayWords.some((h) => h.startsWith(w)))) score = label.split(" ").some((h) => h.startsWith(words[0]!)) ? 3.5 : 4.5;
    }

    if (score !== null) scored.push({ ...entry, score: score + (kind === "section" ? 0.5 : 0), kind });
  }

  return scored.sort((a, b) => a.score - b.score || a.label.localeCompare(b.label)).slice(0, limit);
}
