import { subsiteResponse } from "@/lib/subsites/document";
import { SOCIAL_DOC } from "@/features/social-site/document";

import View, { metadata } from "./view";

/** This page as plain HTML (lib/subsites/document.ts) — the view is the page component, this route renders it. */
export const revalidate = 3600;

export async function GET() {
  return subsiteResponse(SOCIAL_DOC, { meta: metadata, body: await View(), path: "/explore" });
}
