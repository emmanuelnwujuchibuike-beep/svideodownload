/**
 * Tapping a feed video opens it in Reels (owner 2026-12-19). The post goes ahead of the Reels list in memory, so Reels
 * draws it on its first frame, on the pooled player the feed was already playing; nothing waits for the network.
 */
import type { FeedItem } from "@frenzsave/sdk";

const leads = new Map<string, FeedItem>();

export function setReelLead(item: FeedItem): void {
  leads.clear();
  leads.set(item.id, item);
}

/** The post Reels should open on, once. */
export function takeReelLead(id: string | undefined): FeedItem | null {
  if (!id) return null;
  const item = leads.get(id) ?? null;
  leads.delete(id);
  return item;
}

/** The Reels list with the tapped post first, never twice. */
export function withLead(lead: FeedItem | null, items: FeedItem[]): FeedItem[] {
  return lead ? [lead, ...items.filter((i) => i.id !== lead.id)] : items;
}
