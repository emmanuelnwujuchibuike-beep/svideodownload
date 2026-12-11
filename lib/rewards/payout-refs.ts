/**
 * Payout references, one per withdrawal and rail (2026-10-24). The prefix says which provider sent a transfer, so
 * rejecting, settling and reconciling always ask THAT provider: Paystack `frenz_wd_<id>`, Flutterwave `frenz_fwd_<id>`, Korapay `frenz_kpd_<id>` (2026-12-11).
 */
export const PAYSTACK_REF = (withdrawalId: string) => `frenz_wd_${withdrawalId.replace(/-/g, "")}`;
export const FLUTTERWAVE_REF = (withdrawalId: string) => `frenz_fwd_${withdrawalId.replace(/-/g, "")}`;
export const isFlutterwavePayoutRef = (r: string | null | undefined): r is string => !!r && r.startsWith("frenz_fwd_");
/** 2026-12-11: Korapay payouts (the rail for African banks since Paystack and Flutterwave were switched off) */
export const KORAPAY_PAYOUT_REF = (withdrawalId: string) => `frenz_kpd_${withdrawalId.replace(/-/g, "")}`;
export const isKorapayPayoutRef = (r: string | null | undefined): r is string => !!r && r.startsWith("frenz_kpd_");
export const isPayoutRef = (r: string | null | undefined): r is string => !!r && (r.startsWith("frenz_wd_") || r.startsWith("frenz_fwd_") || r.startsWith("frenz_kpd_"));
