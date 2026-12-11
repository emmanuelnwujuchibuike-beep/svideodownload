import type { DownloadRecord, VideoMetadata } from "@/types";

/** 2026-12-10: who posted a link (name, @username, picture) as History keeps it — null when the platform said nothing. */
export function creatorOf(m: Pick<VideoMetadata, "creator" | "creatorHandle" | "creatorAvatar">): DownloadRecord["creator"] {
  const name = m.creator?.trim() || null;
  const handle = m.creatorHandle?.trim().replace(/^@/, "") || null;
  const avatar = m.creatorAvatar && /^https:\/\//.test(m.creatorAvatar) ? m.creatorAvatar : null;
  return name || handle || avatar ? { name, handle, avatar } : null;
}
