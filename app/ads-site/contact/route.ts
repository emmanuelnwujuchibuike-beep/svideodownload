import { subsiteResponse } from "@/lib/subsites/document";
import { FORM_SCRIPT } from "@/lib/subsites/scripts";
import { ADS_DOC } from "@/features/ads-site/document";

import View, { metadata } from "./view";

/** This page as plain HTML (lib/subsites/document.ts) — the view is the page component, this route renders it. */
export const dynamic = "force-static";

export async function GET() {
  return subsiteResponse(ADS_DOC, { meta: metadata, body: await View(), path: "/contact", script: FORM_SCRIPT });
}
