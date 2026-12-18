/**
 * Where this account's Secret Chat key lives (pure, for tests). The website keeps ONE public key per account
 * (migration 0062: one device per account) — whichever device published last is the one others encrypt to.
 *
 *   ready     this phone holds the key everyone encrypts to
 *   new       no key anywhere yet: set one up on this phone without asking (as the website does)
 *   elsewhere another device (a browser) holds it: ask before moving Secret Chats to this phone
 *   replaced  this phone had a key, but another device has since published its own
 */
export type IdentityState = "ready" | "new" | "elsewhere" | "replaced";

export function identityState(localSpki: string | null, serverSpki: string | null): IdentityState {
  if (localSpki && serverSpki === localSpki) return "ready";
  if (!serverSpki) return "new";
  return localSpki ? "replaced" : "elsewhere";
}

/** What moving Secret Chats to this phone means, said plainly before it happens. */
export const MOVE_TITLE = "Use Secret Chats on this phone?";
export const MOVE_BODY =
  "Secret Chats are end-to-end encrypted and work on one device at a time. Another device of yours has them now. Moving them here means new messages open on this phone, older ones stay readable only on the other device, and that device can't open new ones.";

/** The phone's keychain entry for an account's secret key (never leaves this phone, never backed up). */
export const identityKeyName = (userId: string) => `frenz.secret.identity.${userId.replace(/[^a-zA-Z0-9]/g, "")}`;
