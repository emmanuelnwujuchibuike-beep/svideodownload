/**
 * The words of the payment region page (2026-12-11), with no imports: the browser's message tables read them without
 * pulling the location code (lib/payments/region.ts) into a bundle.
 */
export const REGION_COPY = {
  required: "Choose where you're paying from first.",
  blocked: "Card and bank payments are only for members in Africa. Choose Rest of the world to pay with crypto.",
  cryptoOnly: "Outside Africa, payments are made in crypto through your wallet.",
} as const;
