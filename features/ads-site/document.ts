import type { SubsiteDocument } from "@/lib/subsites/document";
import { REF_CARRY_SCRIPT } from "@/lib/subsites/scripts";

import { AdsFooter, AdsHeader } from "./chrome";

/** ad.frenzsave.com's page frame (lib/subsites/document.ts) — with the creator referral carry on every page. */
export const ADS_DOC: SubsiteDocument = { template: "%s · Frenzsave Ads", Header: AdsHeader, Footer: AdsFooter, folder: "/ads-site", script: REF_CARRY_SCRIPT };
