import { appClientOf } from "@/lib/sub/app-offer";

/**
 * Frenz AI in the iPhone app (owner, 2026-12-19: "All AI features must be in the iOS app but with care for App Store
 * guidelines"). Apple's guideline 3.1.1 says digital features are paid for with Apple's in-app purchase, and that isn't
 * set up yet. So a request from the iPhone app (X-Client: ios) may run Frenz AI only when nothing is spent: the
 * complimentary creation and the free tools (the assistant, captions, descriptions, translation). Anything that would
 * take credits, a plan's included credits or wallet funds is refused here, on the server, whatever the app shows.
 *
 * Every AI route where money moves calls this before funding (lib/ai/ios-rule.test.ts names them and fails if one
 * stops). A web or Android request is never affected, and the header can only ever narrow what a caller gets.
 */
export function iphoneFreeOnly(request: Request): boolean {
  return appClientOf(request) === "ios";
}
