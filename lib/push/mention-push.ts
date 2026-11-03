import { defaultPriorityFor } from "@/lib/notifications/priority";
import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { pushPerson } from "@/lib/push/identity";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Device push for an @mention in a comment (notification audit 2026-11-03, owner-approved Phase 2).
 *
 * Before this, a comment mention wrote its in-app row (the `notify_on_comment_mention` trigger, 0037, rewritten
 * in 0232) and never pushed: lib/push/social-push.ts knows like / save / comment / reply / follow / repost only.
 *
 * ── Who is pushed: EXACTLY the rows the trigger wrote ───────────────────────
 * There is no second mention parser here. The trigger already decides, in the same statement as the comment
 * insert: distinct @handles only; never the commenter; never the post owner or the parent comment's author (they
 * get the comment / reply notification, and its push, instead); never across a block either way; and only when
 * the mentioned member's mention policy (everyone / following / friends / nobody) allows it. Each such member gets
 * one `mention` row carrying this comment's id — so reading those rows back IS the recipient list, with the
 * trigger's rules intact and no chance of the two drifting apart. No row, no push: an ordinary comment pushes
 * nothing new.
 *
 * One rule the trigger does not apply: a member who MUTED the commenter (muted_creators — an expired temporary
 * mute no longer counts) gets no push. The in-app row stays, as the trigger wrote it.
 *
 * Delivery is the ordinary social push: sendSmartPush with the type's priority (medium) and the `social`
 * category — the member's master / push / category switches, Do Not Disturb, focus modes, quiet hours, delivery
 * rules, lock-screen privacy and the burst cap all apply, and a held push is stamped on the trigger's row. Mentions
 * have no email today, and none is added.
 *
 * Best-effort and never throws — call it in `after()`, once per comment insert. The `tag` is per comment, so even
 * a repeated call collapses into the same notification on the device.
 */
export async function pushCommentMentions(opts: { actorId: string; postId: string; commentId: string }): Promise<{ pushed: number; skipped: number }> {
  const none = { pushed: 0, skipped: 0 };
  try {
    const db = createAdminClient();
    const { data: rows } = await db.from("notifications").select("user_id").eq("comment_id", opts.commentId).eq("type", "mention").eq("actor_id", opts.actorId);
    const recipients = [...new Set(((rows ?? []) as { user_id: string }[]).map((r) => r.user_id))].filter((id) => id !== opts.actorId);
    if (recipients.length === 0) return none;

    const [muters, post, who] = await Promise.all([mutersOf(db, opts.actorId, recipients), db.from("posts").select("title").eq("id", opts.postId).maybeSingle(), pushPerson(opts.actorId)]);
    const title = ((post.data as { title?: string | null } | null)?.title ?? "").trim();
    const targets = recipients.filter((id) => !muters.has(id));

    await Promise.all(
      targets.map((recipientId) =>
        sendSmartPush(
          recipientId,
          {
            title: who.name,
            body: title ? `Mentioned you in a comment · ${title}` : "Mentioned you in a comment",
            genericBody: "New activity on Frenz",
            url: `/p/${opts.postId}`,
            icon: who.icon,
            tag: `mention:${opts.commentId}`,
            actorId: opts.actorId,
          },
          defaultPriorityFor("mention"),
          "social",
          // the trigger wrote the in-app row; a held or in-app-only decision is stamped on it
          { recorded: { type: "mention", actorId: opts.actorId } },
        ).catch(() => null),
      ),
    );
    return { pushed: targets.length, skipped: recipients.length - targets.length };
  } catch {
    return none;
  }
}

type Db = ReturnType<typeof createAdminClient>;

/** Members among `ids` who muted `actorId` and whose mute has not ended. A database before 0232 has no expiry column. */
async function mutersOf(db: Db, actorId: string, ids: string[]): Promise<Set<string>> {
  const now = Date.now();
  let res = await db.from("muted_creators").select("muter_id, expires_at").eq("muted_id", actorId).in("muter_id", ids);
  if (res.error) res = (await db.from("muted_creators").select("muter_id").eq("muted_id", actorId).in("muter_id", ids)) as typeof res;
  if (res.error) return new Set();
  return new Set(
    ((res.data ?? []) as { muter_id: string; expires_at?: string | null }[]).filter((m) => !m.expires_at || Date.parse(m.expires_at) > now).map((m) => m.muter_id),
  );
}
