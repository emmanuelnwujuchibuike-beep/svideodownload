import { MONETAG_SLOT_LABELS } from "@/lib/monetization/monetag-track";
import { getEvents } from "@/lib/platform/events-registry";

/**
 * Pure formatting for the admin activity feed — split out of `activity.ts` (which
 * is `server-only`) so the label/detail logic is unit-testable.
 */

/** Event types worth showing in the operator feed. `api_call`/`experiment_exposure`
 *  would flood it — widen this set deliberately.
 *
 *  `download` is intentionally ABSENT: downloads are rendered from the canonical
 *  `downloads` table (see activity.ts). Including the event type too would render
 *  the same download twice — once as `e:<id>` and once as `d:<id>` — which the
 *  id-based dedup can't catch because the ids differ. That was the duplicate
 *  activity the operator reported. */
export const NOTABLE = new Set([
  "ad_click",
  "ad_impression",
  "affiliate_click",
  // Rewarded-ad lifecycle (owner, 2026-08-23: "reward ad watched … wired in
  // the admin dashboard in live activity"). Both halves are listed on
  // purpose — see the note in lib/platform/events-registry.ts for why the
  // started/granted pair is what makes the feed answer "do rewarded ads
  // actually complete?" rather than just "a reward existed".
  "reward_started",
  "reward_granted",
  /*
    Multi-Link batch lifecycle (owner, 2026-08-25: "see in live activity which
    user used multi links"). All three, because the feed has to answer both
    halves of the question — a batch that RAN and a batch that was REFUSED are
    equally worth seeing, and a feed showing only successes makes a limit that
    is biting look like quiet demand.
  */
  // Bottom/history banner lifecycle — see events-registry.ts.
  "banner_filled",
  "banner_empty",
  "banner_click",
  // Monetag — deliberately NOT the banner events; see events-registry. Only a VIEW and a CLICK (owner, 2026-12-10: "see
  // monetag as view and click and not as requested"): a tag being requested is no longer recorded (monetag-report.ts).
  "monetag_rendered",
  "monetag_interaction",
  "interstitial_filled",
  "interstitial_empty",
  "interstitial_click",
  "batch_authorized",
  "batch_started",
  "batch_refused",
  // owner 2026-12-01: every download-limit refusal, with who, which limit and the link
  "download_limit_hit",
  "subscribe",
  "subscribe_cancel",
  // owner 2026-12-16: a member set up their Private History PIN
  "private_pin_set",
  "api_key_created",
  "upgrade_prompt_view",
  "pwa_installed",
]);

/**
 * What each display placement is called in the admin.
 *
 * The Monetag entries are SPREAD IN from the format and moment registries
 * rather than typed out, so a format or moment added there is legible here the
 * same day — the same discipline /api/track's slot list follows, and for the
 * same reason: a row nobody labelled prints its raw id at an operator.
 */
const SLOT_LABELS: Record<string, string> = {
  ...MONETAG_SLOT_LABELS,
  bottomnav: "Bottom banner",
  history: "History banner",
  historyfallback: "History above grid (fallback)",
  historyfeed: "History in-feed (Yesterday)",
  historyfeedlastweek: "History in-feed (Last week)",
  landing: "Landing banner",
  sticky: "Sticky banner",
  interstitial: "Full-page interstitial",
};

const EVENT_LABELS: Record<string, string> = Object.fromEntries(
  getEvents().map((e) => [e.id, e.label]),
);

export function eventLabel(type: string): string {
  return EVENT_LABELS[type] ?? type;
}

/** "daily limit" / "weekly limit" — a guest's one download a day is their daily limit. */
export function limitHitPeriod(period: unknown): "daily limit" | "weekly limit" {
  return period === "week" ? "weekly limit" : "daily limit";
}

/**
 * The title of a download-limit hit — in Live activity, the admin push and the admin email (owner 2026-12-01: "the label
 * should not be upgrade prompt — the upgrade card on the result already says that — a title like <username> hit daily
 * limit / weekly limit, with the user's name or email"). Pure.
 */
export function limitHitTitle(meta: Record<string, unknown> | null, fallbackName?: string | null): string {
  const m = meta ?? {};
  const name =
    (typeof m.member === "string" && m.member) ||
    (typeof m.email === "string" && m.email) ||
    fallbackName ||
    (m.audience === "guest" ? "A guest" : "A member");
  return `${name} hit ${limitHitPeriod(m.period)}`;
}

/** A short human detail for an event, from its metadata. Pure. */
export function eventDetail(type: string, metadata: Record<string, unknown> | null): string | null {
  const m = metadata ?? {};
  switch (type) {
    case "ad_click":
    case "ad_impression":
      return m.zone ? String(m.zone) : null;
    /*
      The PLACEMENT and the PAGE, because "the banner did not show" is always
      about a particular one of each.

      🔴 The placement is named the way the OPERATOR names it, not the way the
      code does (owner, 2026-08-31: "it is showing bottom NAV fill, i didnt ask
      for that, i said bottom banner activity not bottom NAV"). `bottomnav` is
      an internal slot id; the thing it renders is the Bottom banner, which is
      also what it is called in the admin. A feed that reads back the source
      code makes the operator translate it.
    */
    case "monetag_requested":
    case "monetag_rendered":
    case "monetag_interaction":
    case "banner_filled":
    case "banner_empty":
    case "banner_click":
    case "interstitial_filled":
    case "interstitial_empty":
    case "interstitial_click": {
      const slot = m.slot ? SLOT_LABELS[String(m.slot)] ?? String(m.slot) : null;
      const path = m.path ? String(m.path) : null;
      return [slot, path].filter(Boolean).join(" · ") || null;
    }
    case "subscribe":
    case "subscribe_cancel":
      return m.plan ? String(m.plan) : null;
    case "private_pin_set":
      return m.plan ? `Private History · ${String(m.plan)}` : "Private History";
    case "affiliate_click":
      return m.offerId ? String(m.offerId) : null;
    case "reward_started":
    case "reward_granted": {
      // "video · 3 items" — the reward TYPE is what an operator is scanning
      // for (is it the HD-video reward or the batch one that people finish?),
      // and the count says how much a single completed watch unlocked.
      const type = m.rewardType ? String(m.rewardType) : null;
      const count = typeof m.items === "number" ? m.items : null;
      const parts = [type, count !== null ? `${count} item${count === 1 ? "" : "s"}` : null].filter(Boolean);
      return parts.length > 0 ? parts.join(" · ") : null;
    }
    case "batch_authorized": {
      // "3 sources · 16 items · free" — the shape of the batch, which is what
      // an operator is scanning the feed for.
      const sources = typeof m.sources === "number" ? m.sources : null;
      const items = typeof m.items === "number" ? m.items : null;
      const parts = [
        sources !== null ? `${sources} source${sources === 1 ? "" : "s"}` : null,
        items !== null ? `${items} item${items === 1 ? "" : "s"}` : null,
        m.plan ? String(m.plan) : null,
      ].filter(Boolean);
      return parts.length > 0 ? parts.join(" · ") : null;
    }
    case "batch_refused":
      // WHICH limit bit. Without it the feed says a batch failed and leaves the
      // operator to guess between a spent allowance and a source ceiling.
      return m.reason ? String(m.reason).toLowerCase().replace(/_/g, " ") : null;
    case "download_limit_hit": {
      const period = m.period === "week" ? "weekly limit" : m.period === "sign_in" ? "guest — asked to sign in" : "daily limit";
      const parts = [
        period,
        m.audience ? String(m.audience) : null,
        m.limit !== undefined && m.limit !== null ? `${m.limit} allowed` : null,
        typeof m.attempt_today === "number" && m.attempt_today > 1 ? `retry ${m.attempt_today - 1} today` : null,
        m.shared ? "shared with another account on this phone" : null,
        [m.city, m.country].filter(Boolean).map(String).join(", ") || null,
        m.vpn_suspected ? "VPN suspected" : null,
        m.device ? String(m.device).slice(0, 60) : null,
        m.link ? String(m.link).slice(0, 80) : null,
      ].filter(Boolean);
      return parts.join(" · ");
    }
    case "batch_started":
      return m.allowed === false ? "allowance already spent" : "downloading";
    case "upgrade_prompt_view":
      return m.kind ? String(m.kind) : null;
    default:
      return null;
  }
}
