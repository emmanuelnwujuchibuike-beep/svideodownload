import type { SubsiteDocument } from "@/lib/subsites/document";

import { WallpapersFooter, WallpapersHeader } from "./chrome";

/** wallpapers.frenzsave.com's page frame (lib/subsites/document.ts). */
/** The library's images live on Supabase storage: the connection opens while the HTML still arrives (slow 4G budget, 2 s). */
const IMAGE_ORIGIN = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : null;

export const WALLPAPERS_DOC: SubsiteDocument = {
  template: "%s · Frenz Wallpapers",
  Header: WallpapersHeader,
  Footer: WallpapersFooter,
  folder: "/wallpapers-site",
  preconnect: IMAGE_ORIGIN ? [IMAGE_ORIGIN] : [],
};
