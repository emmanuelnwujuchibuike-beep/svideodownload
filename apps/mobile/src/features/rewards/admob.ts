/**
 * Google AdMob rewarded ads — the app side (0365).
 *
 * PLANNED, not in this build: AdMob is a native SDK (react-native-google-mobile-ads) that needs the owner's AdMob APP
 * ids (iOS and Android) compiled into the app — an iOS build without one crashes at launch — so it ships with the next
 * native build once those ids exist. Until then `ADMOB_IN_APP` is false and the gate goes straight to the Frenz
 * campaign (the admin's AdMob unit ids are kept and used as soon as a build carries the SDK).
 *
 * When it lands: load a RewardedAd for `unit` with serverSideVerificationOptions { userId, customData: sessionId } so
 * AdMob's callback (/api/admob/ssv) grants the same session, and resolve "earned" on EARNED_REWARD, "no_fill" on a
 * load error, "closed" when dismissed before the reward.
 */
export const ADMOB_IN_APP = false;

export type AdmobOutcome = "earned" | "no_fill" | "closed";

export async function showAdmobRewarded(_unit: string, _ssv: { userId: string; sessionId: string }): Promise<AdmobOutcome> {
  return "no_fill";
}
