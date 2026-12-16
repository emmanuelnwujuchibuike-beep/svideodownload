/**
 * Event Registry — the declared catalogue of every analytics event the platform
 * emits. This is the brief's "Event Registry™", made real: one typed list that is
 * the single source of truth for `EventType`, so a new event is documented (label,
 * domain, metadata contract) at the moment it is added, and the union that
 * `trackEvent` accepts is *derived from* this list rather than maintained beside it.
 *
 * This is NOT an event BUS. Cross-module delivery is still direct calls + Supabase
 * realtime; a formal bus stays deferred until a genuine second consumer exists (see
 * docs/CONSTITUTION.md, Article VI). This registry is the naming/authoring plane.
 *
 * Events are written through `lib/analytics/events.ts` into the shared `events`
 * table (`type`, `user_id`, `metadata`).
 */

export type EventDomain =
  | "download"
  | "monetization"
  | "growth"
  | "api"
  | "experiment";

export interface EventDef {
  /** The `type` written to the events table. Stable, snake_case. Never reuse. */
  id: string;
  label: string;
  description: string;
  domain: EventDomain;
  /** Documented keys expected in `metadata` (the contract, for humans + review). */
  metadata?: readonly string[];
}

/**
 * `as const satisfies` gives us both: the literal ids survive (so `EventType` is a
 * precise union, not `string`), AND each entry is structurally checked against
 * `EventDef`. Adding an event here is the only way to make `trackEvent` accept it.
 */
export const EVENTS = [
  { id: "download", label: "Download", description: "A media download completed.", domain: "download", metadata: ["platform", "kind"] },
  { id: "ad_impression", label: "Ad impression", description: "An ad unit rendered.", domain: "monetization", metadata: ["zone", "adId"] },
  { id: "ad_click", label: "Ad click", description: "An ad unit was clicked.", domain: "monetization", metadata: ["zone", "adId"] },
  { id: "affiliate_click", label: "Affiliate click", description: "An affiliate offer was clicked.", domain: "monetization", metadata: ["offerId", "country", "device"] },
  /*
    Rewarded-ad lifecycle (owner, 2026-08-23: "I want all impression, clicks,
    reward ad watched and all information … wired in the admin dashboard in
    live activity").

    TWO events, not one, because the gap between them is the only number that
    says whether rewarded ads actually work: `reward_started` is the moment a
    visitor chose to watch, `reward_granted` is the moment the server accepted
    the reward. Recording only the grant would make the funnel look perfect —
    every reward that exists completed, by definition — and hide every
    abandoned or failed watch, which is exactly the metric worth having.

    Emitted from the reward-session lifecycle (lib/monetization/reward-sessions.ts),
    NOT from the client: the client already reports "ad finished", and that claim
    is precisely what the server refuses to trust. These fire where the session
    row actually changes state.
  */
  { id: "reward_started", label: "Reward ad started", description: "A visitor opened a rewarded ad to unlock a download.", domain: "monetization", metadata: ["rewardType", "items"] },
  { id: "reward_granted", label: "Reward ad completed", description: "A rewarded ad was verified and the download authorized.", domain: "monetization", metadata: ["rewardType", "items"] },
  /*
    ExoClick DISPLAY banner lifecycle (owner, 2026-08-31: "wire the bottom
    banner ad activity to the admin live activity").

    TWO events, for the same reason the reward pair above is two: the question
    is not "did a banner exist" but "was one ASKED for and did one ARRIVE". The
    banner is reported as showing once and then never again, and from the
    outside a slot that was never served and a slot the network declined look
    identical — both are a blank space. `banner_empty` is the one that earns
    its place: it is the only record of the loader being asked and answering
    with nothing, carrying WHICH slot and WHICH page.

    Client-emitted, unavoidably: only the browser can see whether the network's
    own script put a creative in the placeholder. Fired once per state change
    per mount, never per frame.
  */
  { id: "banner_filled", label: "Banner impression", description: "A display banner rendered a creative.", domain: "monetization", metadata: ["slot", "path"] },
  { id: "banner_empty", label: "Banner no-fill", description: "A display banner was served but no creative arrived.", domain: "monetization", metadata: ["slot", "path"] },
  /*
    The CLICK half (owner, 2026-08-31: "the ad activity in admin dashboard
    suppose to be impression and click").

    ⚠️ HONEST LIMIT, so nobody reads a zero here as "nobody clicks". This can
    only see a click that lands on a creative in OUR document — which is the
    case for the sticky zone, whose creative is a plain <img>. When the network
    serves the creative inside an <iframe>, the click happens in another
    browsing context and is invisible to us by design; ExoClick's own dashboard
    remains the authority on click counts and revenue. This makes the feed show
    real engagement as it happens, not replace their reporting.
  */
  /*
    MONETAG lifecycle — its OWN three events, not the banner ones.

    Owner, 2026-09-03: "i see no fill in admin live activity, in monetag fetch
    and download complete." They were reading it correctly and the feed was
    wrong. Monetag rows were reusing `banner_empty`, whose label is "Banner
    no-fill" — the record of a loader being ASKED and answering with NOTHING.
    For Monetag that beacon means something completely different: we injected
    the tag. Whether a creative followed is invisible to us at that instant,
    because these formats place themselves in their own frame on their own
    schedule. So the feed was announcing a failure that had not happened.

    Three events, because the questions are genuinely different:
      requested   — we asked. The denominator.
      rendered    — the network DREW something, observed on screen.
      interaction — a pointer landed on what it drew.

    There is no monetag_click. See lib/monetization/monetag-track.ts.
  */
  { id: "monetag_requested", label: "Monetag tag requested", description: "A Monetag loader was injected. Not an impression.", domain: "monetization", metadata: ["slot", "path"] },
  { id: "monetag_rendered", label: "Monetag impression", description: "A Monetag creative was seen drawn on screen.", domain: "monetization", metadata: ["slot", "path"] },
  { id: "monetag_interaction", label: "Monetag interaction", description: "A pointer landed on a Monetag creative. A lower bound.", domain: "monetization", metadata: ["slot", "path"] },
  { id: "banner_click", label: "Banner click", description: "A visitor clicked a display banner. Only observable for creatives rendered outside an iframe — the network's own dashboard remains authoritative.", domain: "monetization", metadata: ["slot", "path"] },
  { id: "interstitial_click", label: "Interstitial click", description: "A visitor clicked a full-page interstitial. Same iframe limitation as banner_click.", domain: "monetization", metadata: ["slot", "path"] },
  /*
    ExoClick FULLPAGE INTERSTITIAL (owner, 2026-08-31: "wire the exoclick
    interstial activity to the admin dashboard live activity").

    Separate from the banner pair because it answers a different question. A
    banner not filling is lost revenue; an INTERSTITIAL not filling means every
    idle timeout, back-swipe and download moment asked for a takeover and got
    nothing — and since the network owns that whole experience once it fires,
    these two rows are the only thing on our side that can say it happened.
  */
  { id: "interstitial_filled", label: "Interstitial shown", description: "A full-page interstitial rendered.", domain: "monetization", metadata: ["slot", "path"] },
  { id: "interstitial_empty", label: "Interstitial empty", description: "A full-page interstitial was requested but nothing rendered.", domain: "monetization", metadata: ["slot", "path"] },
  /*
    Multi-Link batch lifecycle, emitted SERVER-side from
    app/api/downloads/batch/* — the three moments where the server itself made
    a decision, which is the only part of the flow worth auditing.

    `batch_refused` is the one that earns its place: it is the only record of a
    limit actually biting (daily allowance spent, source ceiling exceeded,
    feature switched off), carrying WHICH limit in `reason`. Without it the
    admin can see batches that ran and has no way to tell a quiet feature from
    one that is refusing everybody. The client-side funnel (panel opened,
    source added, post selected…) stays in the client analytics types, where
    the rest of the UI funnel already lives.
  */
  { id: "batch_authorized", label: "Batch authorized", description: "A multi-link batch passed the server-side plan and quota check.", domain: "download", metadata: ["sources", "items", "plan"] },
  { id: "batch_refused", label: "Batch refused", description: "A multi-link batch was refused by a server-side limit.", domain: "download", metadata: ["reason", "sources", "items"] },
  /* owner 2026-12-01: "see in admin live activity when a user hit the download limit — who, when, the link and other details" */
  { id: "download_limit_hit", label: "Download limit hit", description: "A free visitor was refused a download by a daily or weekly limit (or a guest was asked to sign in).", domain: "download", metadata: ["period", "plan", "audience", "link", "limit", "country", "shared"] },
  { id: "batch_started", label: "Batch started", description: "A multi-link batch spent its allowance and began downloading.", domain: "download", metadata: ["batchId", "allowed"] },
  { id: "subscribe", label: "Subscribe", description: "A paid subscription started.", domain: "monetization", metadata: ["plan"] },
  /* owner 2026-12-16: "make admin to see when a user set up private history pin" — Admin → Live activity (Members) */
  { id: "private_pin_set", label: "Private PIN set up", description: "A member created the PIN that locks their Private History.", domain: "growth", metadata: ["plan"] },
  { id: "subscribe_cancel", label: "Subscription cancelled", description: "A paid subscription ended.", domain: "monetization", metadata: ["plan"] },
  { id: "api_call", label: "API call", description: "A developer-API request was served.", domain: "api" },
  { id: "api_key_created", label: "API key created", description: "A developer created an API key.", domain: "api" },
  { id: "upgrade_prompt_view", label: "Upgrade prompt view", description: "An upgrade prompt was shown.", domain: "growth" },
  { id: "pwa_install_prompt_shown", label: "Install prompt shown", description: "The PWA install prompt was shown.", domain: "growth" },
  { id: "pwa_install_accepted", label: "Install accepted", description: "The visitor accepted the install prompt.", domain: "growth" },
  { id: "pwa_install_dismissed", label: "Install dismissed", description: "The visitor dismissed the install prompt.", domain: "growth" },
  { id: "pwa_installed", label: "PWA installed", description: "The app was installed to the home screen.", domain: "growth" },
  /*
    The /earn creator funnel (owner SEO brief 2026-10-11). Written server-side by
    /earn/start, one row per tap, and once when setup completes — never per page
    view (page_view already covers /earn). Stage, plus whether the visitor was
    signed in; never a price, a handle or anything a subscriber did.
      cta        tapped Start Earning while signed out → sent to sign in
      returned   came back from sign-in (or sign-up) to /earn/start
      setup      reached their own private post setup screen
      completed  finished private post setup (saveSubSettings complete)
  */
  { id: "earn_funnel", label: "Creator earn funnel", description: "A step of the /earn page → sign in → private post setup funnel.", domain: "growth", metadata: ["stage", "signedIn"] },
  { id: "experiment_exposure", label: "Experiment exposure", description: "An enrolled visitor was exposed to an experiment arm.", domain: "experiment", metadata: ["experiment", "variant"] },
] as const satisfies readonly EventDef[];

/** The union of every declared event id. `trackEvent` accepts exactly these. */
export type EventType = (typeof EVENTS)[number]["id"];

/** All declared events, in declaration order. */
export function getEvents(): readonly EventDef[] {
  return EVENTS;
}

/** One event definition by id. */
export function getEvent(id: EventType): EventDef | undefined {
  return EVENTS.find((e) => e.id === id);
}
