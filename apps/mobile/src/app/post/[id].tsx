/**
 * A post, opened from the feed's Comments button or from a grid (Profile, Explore): the post as the feed draws
 * it, its comments (threaded one level, like the website), and a composer. Everything comes from the website's
 * routes; who may comment (off, followers-only, blocked, muted) is the server's answer, not the app's guess.
 */
import {
  type CommentsResponse,
  type FeedItem,
  type PostComment,
} from "@frenzsave/sdk";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Button, Notice } from "@/components/ui";
import { toggled } from "@/features/feed/feed-state";
import { FeedCard } from "@/features/feed/FeedCard";
import { CommentComposer, CommentRow, messageFor } from "@/features/comments/CommentParts";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Loaded = {
  key: string;
  item: FeedItem | null;
  comments: CommentsResponse | null;
  error: string | null;
};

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
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);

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
          <CommentComposer
            signedIn={signedIn}
            canComment={!comments || comments.canComment}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSend={async (body) => {
              await getApi().addComment(String(id), body, replyTo?.id ?? null);
              setReplyTo(null);
              setNonce((n) => n + 1);
            }}
          />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
