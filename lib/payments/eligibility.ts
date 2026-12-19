import "server-only";

import { NextResponse } from "next/server";

import { appleIapEnabled } from "@/lib/apple/config";
import { getLandingSettings } from "@/lib/landing/settings";
import { methodAllowed, type PayMethod, type PayPlatform, type ProductKind } from "@/lib/sdk/payments";
import { appClientOf } from "@/lib/sub/app-offer";

/**
 * The server's side of lib/sdk/payments.ts. Every payment route a native app can reach asks `refuseForPlatform` before
 * any money moves, so what the rules don't allow on this platform is refused here, whatever an app shows.
 *
 * The platform is the SDK's X-Client header. It can only NARROW what a caller gets: "ios" and "android" remove
 * methods; a caller that leaves it out is the website, which pays only by the website's own routes. Whether a rail is
 * configured is each route's own check — here every rail counts as ready, so this answers only "may this platform".
 */
export function platformOf(request: Request): PayPlatform {
  return appClientOf(request);
}

export async function platformAllows(request: Request, kind: ProductKind, method: PayMethod): Promise<boolean> {
  const platform = platformOf(request);
  const apple = platform === "ios" ? (await getLandingSettings()).frenzCoin.apple.products : [];
  return methodAllowed(kind, method, { platform, coinReady: true, bachsReady: true, providerReady: true, appleReady: appleIapEnabled(), appleProducts: apple });
}

/** A 403 with a calm message when the platform may not pay this way, else null. */
export async function refuseForPlatform(request: Request, kind: ProductKind, method: PayMethod): Promise<NextResponse | null> {
  if (await platformAllows(request, kind, method)) return null;
  return NextResponse.json({ error: "This isn't available in this app.", code: "NOT_ON_THIS_PLATFORM" }, { status: 403 });
}
