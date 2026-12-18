/**
 * A post, opened from the feed's Comments button or from a grid (Profile, Explore): the post as the feed draws
 * it, its comments (threaded one level, like the website), and a composer. Everything comes from the website's
 * routes; who may comment (off, followers-only, blocked, muted) is the server's answer, not the app's guess.
 */
import {
  FrenzsaveError,
  type CommentsResponse,
  type FeedItem,
  type PostComment,
} from "@frenzsave/sdk";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Avatar, Button, Icon, Notice } from "@/components/ui";
import { toggled } from "@/features/feed/feed-state";
import { FeedCard } from "@/features/feed/FeedCard";
import { CommentGift } from "@/features/gift/CommentGift";
import { getApi } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Loaded = {
  key: string;
  item: FeedItem | null;
  comments: CommentsResponse | null;
  error: string | null;
};

function messageFor(e: unknown, fallback: string): string {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

function CommentRow({
  c,
  reply,
  onReply,
}: {
  c: PostComment;
  reply?: boolean;
  onReply(c: PostComment): void;
}) {
  const { theme } = useTheme();
  const name = c.author?.displayName || c.author?.handle || "Someone";
  return (
    <View
      style={{
        flexDirection: "row",
        gap: theme.spacing.md,
        paddingVertical: 10,
        paddingLeft: reply ? 48 : 0,
      }}
    >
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
          {c.likesCount ? (
            <AppText variant="caption" tone="secondary">
              {c.likesCount} {c.likesCount === 1 ? "like" : "likes"}
            </AppText>
          ) : null}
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
    </View>
  );
}

export default function PostScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";

  const [nonce, setNonce] = useState(0);
  const key = `${id}|${auth.session?.user.id ?? "anon"}|${nonce}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [item, setItem] = useState<FeedItem | null>(null);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    const api = getApi();
    Promise.allSettled([api.postItem(id), api.comments(id)]).then(([p, c]) => {
      if (!live) return;
      setLoaded({
        key,
        item: p.status === "fulfilled" ? p.value : null,
        comments: c.status === "fulfilled" ? c.value : null,
        error:
          p.status === "rejected"
            ? messageFor(p.reason, "This post isn't available.")
            : null,
      });
      setItem(null);
    });
    return () => {
      live = false;
    };
  }, [id, key]);

  const current = loaded?.key === key ? loaded : null;
  const post = item ?? current?.item ?? null;

  async function onReact(p: FeedItem, type: "like" | "save") {
    const next = toggled(p, type);
    setItem(next);
    try {
      if (type === "like") await getApi().like(p.id, next.viewerLiked);
      else await getApi().save(p.id, next.viewerSaved);
    } catch {
      setItem(p);
    }
  }

  async function send() {
    const body = draft.trim();
    if (!body || !id) return;
    setSending(true);
    setSendError(null);
    try {
      await getApi().addComment(id, body, replyTo?.id ?? null);
      setDraft("");
      setReplyTo(null);
      setNonce((n) => n + 1);
    } catch (e) {
      setSendError(messageFor(e, "Your comment didn't post. Try again."));
    } finally {
      setSending(false);
    }
  }

  const comments = current?.comments;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={insets.top + 44}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: theme.spacing.xl }}
        keyboardShouldPersistTaps="handled"
      >
        {!current ? (
          <ActivityIndicator
            style={{ marginTop: theme.spacing.xxl }}
            color={theme.colors.textSecondary}
          />
        ) : !post ? (
          <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
            <Notice tone="error">
              {current.error ?? "This post isn't available."}
            </Notice>
            <Button
              label="Try again"
              variant="outline"
              icon="refresh"
              onPress={() => setNonce((n) => n + 1)}
            />
          </View>
        ) : (
          <>
            <FeedCard
              item={post}
              signedIn={signedIn}
              onReact={(p, t) => void onReact(p, t)}
              onNeedSignIn={() => router.push("/sign-in")}
              playing={focused}
            />
            <View
              style={{
                paddingHorizontal: theme.spacing.lg,
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                paddingTop: theme.spacing.md,
              }}
            >
              <AppText variant="heading">Comments</AppText>
              {!comments ? (
                <Notice tone="error">{"Comments couldn't load."}</Notice>
              ) : comments.comments.length ? (
                comments.comments.map((c) => (
                  <View key={c.id}>
                    <CommentRow c={c} onReply={setReplyTo} />
                    {c.replies.map((r) => (
                      <CommentRow
                        key={r.id}
                        c={r}
                        reply
                        onReply={() => setReplyTo(c)}
                      />
                    ))}
                  </View>
                ))
              ) : (
                <AppText
                  variant="callout"
                  tone="secondary"
                  style={{ paddingVertical: theme.spacing.lg }}
                >
                  No comments yet.
                  {comments.canComment ? " Start the conversation." : ""}
                </AppText>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {post ? (
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            backgroundColor: theme.colors.background,
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.sm,
            paddingBottom: insets.bottom + theme.spacing.sm,
            gap: theme.spacing.sm,
          }}
        >
          {sendError ? <Notice tone="error">{sendError}</Notice> : null}
          {!signedIn ? (
            <Button
              label="Sign in to comment"
              onPress={() => router.push("/sign-in")}
            />
          ) : comments && !comments.canComment ? (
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
                    onPress={() => setReplyTo(null)}
                  >
                    <Icon
                      name="close"
                      size={16}
                      color={theme.colors.textSecondary}
                    />
                  </Pressable>
                </View>
              ) : null}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-end",
                  gap: theme.spacing.sm,
                }}
              >
                <TextInput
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
                    backgroundColor: theme.colors.surface,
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
                    backgroundColor: theme.colors.text,
                    opacity: !draft.trim() || sending ? 0.4 : 1,
                  }}
                >
                  {sending ? (
                    <ActivityIndicator
                      size="small"
                      color={theme.colors.background}
                    />
                  ) : (
                    <Icon
                      name="arrow-up"
                      size={20}
                      color={theme.colors.background}
                    />
                  )}
                </Pressable>
              </View>
            </>
          )}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
