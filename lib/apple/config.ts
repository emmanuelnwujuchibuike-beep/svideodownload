/**
 * Apple in-app purchase switches (0362). Environment only, never `settings`: they decide whether Apple money moves.
 *   APPLE_IAP_ENABLED=1     verify and grant App Store purchases (off until App Store Connect is set up)
 *   APPLE_IAP_SANDBOX=off   refuse Sandbox purchases (on by default: App Review and TestFlight buy in Sandbox)
 */
export function appleIapEnabled(): boolean {
  return process.env.APPLE_IAP_ENABLED === "1";
}

export function appleSandboxAllowed(): boolean {
  return process.env.APPLE_IAP_SANDBOX !== "off";
}
