/**
 * A post's comments, shared by the post page (app/post/[id].tsx) and the Reels comment sheet
 * (features/comments/CommentsSheet.tsx): one comment as the website draws it, and the box you write in. Who may
 * comment is the server's answer (`canComment`), not the app's guess.
 */
import { FrenzsaveError, type PostComment } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, Image, Keyboard, Pressable, TextInput, View } from "react-native";

import { AppText, Avatar, Button, Icon, Notice } from "@/components/ui";
import { CommentGift } from "@/features/gift/CommentGift";
import { getApi } from "@/lib/api";
import { compactCount, relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { likedNext, QUICK_EMOJI } from "./comment-state";

export { groupHas, POSTED_TINT_MS } from "./comment-state";

export function messageFor(e: unknown, fallback: string): string {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

export function CommentRow({
  c,
  reply,
  onReply,
  highlight,
  signedIn = true,
}: {
  c: PostComment;
  reply?: boolean;
  onReply(c: PostComment): void;
  /** The comment you just posted: tinted for a moment, so you land on it. */
  highlight?: boolean;
  signedIn?: boolean;
}) {
  const { theme } = useTheme();
  const router = useRouter();
  const name = c.author?.displayName || c.author?.handle || "Someone";
  const [like, setLike] = useState({ likesCount: c.likesCount, viewerLiked: c.viewerLiked });
  const toggleLike = async () => {
    if (!signedIn) return router.push("/sign-in");
    const before = like;
    const next = likedNext(before);
    setLike(next);
    try {
      await getApi().likeComment(c.id, next.viewerLiked);
    } catch {
      setLike(before);
    }
  };
  return (
    <View
      style={{
        flexDirection: "row",
        gap: theme.spacing.md,
        paddingVertical: 10,
        paddingLeft: reply ? 48 : 0,
        marginHorizontal: -8,
        paddingRight: 8,
        borderRadius: theme.radius.md,
        backgroundColor: highlight ? theme.colors.accentSoft : theme.colors.transparent,
      }}
    >
      <View style={{ width: 8 }} />
      <Avatar
        uri={c.author?.avatarUrl}
        handle={c.author?.handle}
        size={reply ? 30 : 38}
        ring={false}
        label={`${name}'s photo`}
      />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <AppText
            variant="bodyStrong"
            numberOfLines={1}
            style={{ fontSize: 14, flexShrink: 1 }}
          >
            {name}
          </AppText>
          {c.author?.isVerified ? (
            <Icon
              name="checkmark-circle"
              size={13}
              color={theme.colors.brand}
            />
          ) : null}
          <AppText variant="caption" tone="secondary">
            · {relativeTime(c.createdAt)}
          </AppText>
          {c.pinned ? (
            <Icon name="pin" size={12} color={theme.colors.accentInk} />
          ) : null}
        </View>
        {c.body ? <AppText variant="callout">{c.body}</AppText> : null}
        {c.gift ? <CommentGift gift={c.gift} /> : null}
        {c.imageUrl ? (
          <Image
            source={{ uri: c.imageUrl }}
            accessibilityLabel="Picture in the comment"
            style={{
              width: 160,
              height: 160,
              borderRadius: theme.radius.md,
              backgroundColor: theme.colors.fill,
            }}
          />
        ) : null}
        {!c.body && !c.imageUrl && !c.gift ? (
          <AppText variant="caption" tone="secondary">
            Sent a sticker or a voice or video reply — open it on frenzsave.com.
          </AppText>
        ) : null}
        <View style={{ flexDirection: "row", gap: theme.spacing.lg }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Reply to ${name}`}
            hitSlop={6}
            onPress={() => onReply(c)}
          >
            <AppText
              variant="caption"
              style={{
                color: theme.colors.textSecondary,
                fontFamily: theme.typography.bodyStrong.fontFamily,
              }}
            >
              Reply
            </AppText>
          </Pressable>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${like.viewerLiked ? "Unlike" : "Like"} ${name}'s comment, ${like.likesCount} ${like.likesCount === 1 ? "like" : "likes"}`}
        hitSlop={8}
        onPress={() => void toggleLike()}
        style={({ pressed }) => ({ alignItems: "center", paddingTop: 4, minWidth: 28, gap: 2, transform: [{ scale: pressed ? 0.85 : 1 }] })}
      >
        <Icon name={like.viewerLiked ? "heart" : "heart-outline"} size={16} color={like.viewerLiked ? theme.colors.gradient[2] : theme.colors.textSecondary} />
        {like.likesCount ? (
          <AppText variant="caption" tone="secondary">
            {compactCount(like.likesCount)}
          </AppText>
        ) : null}
      </Pressable>
    </View>
  );
}

/** The box you write a comment in; it posts through `onSend` and clears itself when that succeeds. */
export function CommentComposer({
  signedIn,
  canComment,
  replyTo,
  onCancelReply,
  onSend,
  onNeedSignIn,
}: {
  /** Where "Sign in to comment" goes; the sheet closes itself first. Default: the sign-in page. */
  onNeedSignIn?(): void;
  signedIn: boolean;
  canComment: boolean;
  replyTo: PostComment | null;
  onCancelReply(): void;
  /** Posts the comment; the box then clears, the keyboard goes down and the list takes you to it. */
  onSend(body: string): Promise<void>;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  async function send() {
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    setSendError(null);
    try {
      await onSend(body);
      setDraft("");
      // owner 2026-12-19: "it should immediately take me to the comment not stuck in placeholder like am still typing"
      input.current?.blur();
      Keyboard.dismiss();
    } catch (e) {
      setSendError(messageFor(e, "Your comment didn't post. Try again."));
    } finally {
      setSending(false);
    }
  }
  return (
    <>
          {sendError ? <Notice tone="error">{sendError}</Notice> : null}
          {!signedIn ? (
            <Button
              label="Sign in to comment"
              onPress={onNeedSignIn ?? (() => router.push("/sign-in"))}
            />
          ) : !canComment ? (
            <AppText
              variant="caption"
              tone="secondary"
              style={{ textAlign: "center", paddingVertical: theme.spacing.sm }}
            >
              Comments are limited on this post.
            </AppText>
          ) : (
            <>
              {replyTo ? (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: theme.spacing.sm,
                  }}
                >
                  <AppText
                    variant="caption"
                    tone="secondary"
                    style={{ flex: 1 }}
                  >
                    Replying to @{replyTo.author?.handle ?? "comment"}
                  </AppText>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel reply"
                    hitSlop={8}
                    onPress={onCancelReply}
                  >
                    <Icon
                      name="close"
                      size={16}
                      color={theme.colors.textSecondary}
                    />
                  </Pressable>
                </View>
              ) : null}
              <View accessibilityLabel="Quick emoji" style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 }}>
                {QUICK_EMOJI.map((e) => (
                  <Pressable
                    key={e}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${e}`}
                    hitSlop={4}
                    onPress={() => setDraft((d) => d + e)}
                    style={({ pressed }) => ({ padding: 2, transform: [{ scale: pressed ? 1.25 : 1 }] })}
                  >
                    <AppText style={{ fontSize: 24 }}>{e}</AppText>
                  </Pressable>
                ))}
              </View>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-end",
                  gap: theme.spacing.sm,
                }}
              >
                <TextInput
                  ref={input}
                  accessibilityLabel="Write a comment"
                  placeholder={replyTo ? "Write a reply…" : "Add a comment…"}
                  placeholderTextColor={theme.colors.textSecondary}
                  value={draft}
                  onChangeText={setDraft}
                  multiline
                  maxLength={1000}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    maxHeight: 120,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.fill,
                    paddingHorizontal: 16,
                    paddingTop: 11,
                    paddingBottom: 11,
                    color: theme.colors.text,
                    fontFamily: theme.typography.body.fontFamily,
                    fontSize: 16,
                  }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Post comment"
                  disabled={!draft.trim() || sending}
                  onPress={() => void send()}
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    alignItems: "center",
                    justifyContent: "center",
                    // owner: buttons are solid violet
                    backgroundColor: theme.colors.accent,
                    opacity: !draft.trim() || sending ? 0.4 : 1,
                  }}
                >
                  {sending ? (
                    <ActivityIndicator
                      size="small"
                      color={theme.colors.onGradient}
                    />
                  ) : (
                    <Icon
                      name="arrow-up"
                      size={20}
                      color={theme.colors.onGradient}
                    />
                  )}
                </Pressable>
              </View>
            </>
          )}
    </>
  );
}
