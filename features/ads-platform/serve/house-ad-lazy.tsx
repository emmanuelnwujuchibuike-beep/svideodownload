"use client";

import dynamic from "next/dynamic";

/** Its own chunk, fetched only when a slot is actually given to the house ad, so an ad page's first load carries none of it. */
export const HouseAd = dynamic(() => import("./house-ad").then((m) => m.HouseAd), { ssr: false });
