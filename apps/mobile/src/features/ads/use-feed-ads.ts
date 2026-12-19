/**
 * The Feed's ads: the live campaigns for the Feed placement (one request per 5-minute bucket, shared by every screen)
 * and the member's plan (Business sees none). Loads after the feed is up, so it never slows the first paint, and fails
 * empty: with no campaign, a Frenz feature card every 16 posts instead.
 */
import type { BillingPlan } from "@frenzsave/sdk";
import { useEffect, useState } from "react";

import { getApi } from "@/lib/api";
import { env } from "@/lib/env";

import { AD_EVERY, FEED_PAGE, FEED_PLACEMENT, HOUSE_EVERY, HOUSE_PROMOS, loadSelfAds, planSeesFeedAd, poolFor, type SelfAd } from "./self-ads";

const plans = new Map<string, Promise<BillingPlan | null>>();
function planOf(userKey: string): Promise<BillingPlan | null> {
  let p = plans.get(userKey);
  if (!p) {
    p = getApi()
      .me()
      .then((m) => m.plan, () => null);
    plans.set(userKey, p);
  }
  return p;
}

export type FeedAds = { every: number | null; pool: SelfAd[]; offset: number };
const OFF: FeedAds = { every: null, pool: [], offset: 0 };

export function useFeedAds(userKey: string | null, wait: boolean): FeedAds {
  const [ads, setAds] = useState<FeedAds>(OFF);
  useEffect(() => {
    if (wait) return;
    let live = true;
    void Promise.all([userKey ? planOf(userKey) : Promise.resolve<BillingPlan>("free"), loadSelfAds(env.apiBaseUrl)]).then(([plan, payload]) => {
      if (!live) return;
      if (!planSeesFeedAd(plan)) return setAds(OFF);
      const pool = poolFor(payload, FEED_PLACEMENT, FEED_PAGE, Date.now());
      const n = pool.length || HOUSE_PROMOS.length;
      setAds({ every: pool.length ? AD_EVERY : HOUSE_EVERY, pool, offset: Math.floor(Math.random() * n) });
    });
    return () => {
      live = false;
    };
  }, [userKey, wait]);
  return ads;
}
