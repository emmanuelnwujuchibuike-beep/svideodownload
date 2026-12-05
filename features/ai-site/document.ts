import type { SubsiteDocument } from "@/lib/subsites/document";

import { AiFooter, AiHeader } from "./chrome";

/** ai.frenzsave.com's page frame (lib/subsites/document.ts). */
export const AI_DOC: SubsiteDocument = { template: "%s · Frenz AI", Header: AiHeader, Footer: AiFooter, folder: "/ai-site" };
