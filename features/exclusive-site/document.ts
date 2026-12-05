import type { SubsiteDocument } from "@/lib/subsites/document";

import { ExclusiveFooter, ExclusiveHeader } from "./chrome";

/** exclusive.frenzsave.com's page frame (lib/subsites/document.ts): plain HTML, no script. */
export const EXCLUSIVE_DOC: SubsiteDocument = {
  template: "%s · Frenz Exclusive",
  Header: ExclusiveHeader,
  Footer: ExclusiveFooter,
  folder: "/exclusive-site",
};
