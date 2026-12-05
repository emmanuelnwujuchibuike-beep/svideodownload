import { subsiteResponse } from "@/lib/subsites/document";
import { EXCLUSIVE_DOC } from "@/features/exclusive-site/document";

import View, { metadata } from "./view";

/**
 * exclusive.frenzsave.com as plain HTML (lib/subsites/document.ts). Rebuilt at most hourly from the live fee settings —
 * only when a visit asks for it, so nothing runs while nobody is looking.
 */
export const revalidate = 3600;

export async function GET() {
  return subsiteResponse(EXCLUSIVE_DOC, { meta: await metadata(), body: await View(), path: "/" });
}
