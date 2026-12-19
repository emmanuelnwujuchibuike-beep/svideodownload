/** The comment list's plain rules (no React Native), shared by the post page and the comments sheet. */
import type { PostComment } from "@frenzsave/sdk";

/** One tap adds these to the comment, as on the website's comment box. */
export const QUICK_EMOJI = ["❤️", "🙌", "🔥", "👏", "😢", "😍", "😮", "😂"] as const;

/** A like on a comment, optimistic: the heart and count move at once and go back if the server says no. */
export function likedNext(c: { likesCount: number; viewerLiked: boolean }): { likesCount: number; viewerLiked: boolean } {
  const on = !c.viewerLiked;
  return { viewerLiked: on, likesCount: Math.max(0, c.likesCount + (on ? 1 : -1)) };
}

/** Whether a top-level comment is, or holds the reply, with this id: the group the list scrolls to after posting. */
export function groupHas(c: PostComment, id: string | null): boolean {
  return !!id && (c.id === id || c.replies.some((r) => r.id === id));
}

/** How long the comment you just posted stays tinted. */
export const POSTED_TINT_MS = 2400;
