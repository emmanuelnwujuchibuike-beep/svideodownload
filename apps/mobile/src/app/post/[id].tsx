/**
 * A post, opened from the feed's Comments button or from a grid (Profile, Explore): the post as the feed draws
 * it, its comments (threaded one level, like the website), and a composer. Everything comes from the website's
 * routes; who may comment (off, followers-only, blocked, muted) is the server's answer, not the app's guess.
 */
import {
  type CommentsResponse,
  type FeedItem,
  type PostComment,
  type PostPoll,
} from "@frenzsave/sdk";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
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
import { takePrefetchedPost } from "@/features/feed/post-prefetch";
import { FeedCard } from "@/features/feed/FeedCard";
import { CommentComposer, CommentRow, groupHas, messageFor, POSTED_TINT_MS } from "@/features/comments/CommentParts";
import { PollComposerSheet } from "@/features/chat/ChatSheets";
import { PostPollCard } from "@/features/comments/PostPollCard";
import { getApi } from "@/lib/api";
import { avoidOffset, composerBottom } from "@/components/keyboard-space";
import { useKeyboardUp } from "@/components/useKeyboardUp";
import { useTheme } from "@/theme/ThemeProvider";

type Loaded = {
  key: string;
  item: FeedItem | null;
  comments: CommentsResponse | null;
  /** false while the comments are still on their way (the post is already drawn) */
  commentsDone: boolean;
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
  const [quoted, setQuoted] = useState<PostComment | null>(null);
  // the comment you just posted: the page scrolls to it and tints it (owner 2026-12-19: "take me to the comment")
  const [posted, setPosted] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const listTop = useRef(0);
  // the post's poll (the website's post page draws it above the comments); fails open: no poll, nothing drawn
  const [poll, setPoll] = useState<{ key: string; poll: PostPoll | null } | null>(null);
  const [pollNonce, setPollNonce] = useState(0);
  const [pollEditor, setPollEditor] = useState(false);
  const pollKey = `${key}|${pollNonce}`;
  useEffect(() => {
    if (!id) return;
    const ctl = new AbortController();
    getApi()
      .postPoll(id, ctl.signal)
      .then(
        (p) => !ctl.signal.aborted && setPoll({ key: pollKey, poll: p }),
        () => undefined,
      );
    return () => ctl.abort();
  }, [id, pollKey]);
  const shownPoll = poll?.key === pollKey ? poll.poll : poll?.poll ?? null;

  useEffect(() => {
    if (!id) return;
    let live = true;
    const api = getApi();
    // the post is drawn the moment it arrives (its video starts at once); comments follow on their own. A post the
    // grid started loading on finger-down is taken over, never asked for twice (post-prefetch.ts).
    const postReq = (nonce === 0 ? takePrefetchedPost(id) : null) ?? api.postItem(id);
    const commentsReq = api.comments(id);
    postReq.then(
      (value) => {
        if (!live) return;
        setLoaded((prev) => (prev?.key === key && prev.commentsDone ? prev : { key, item: value, comments: null, commentsDone: false, error: null }));
        setItem(null);
      },
      (reason) => {
        if (!live) return;
        setLoaded({ key, item: null, comments: null, commentsDone: true, error: messageFor(reason, "This post isn't available.") });
      },
    );
    void Promise.allSettled([postReq, commentsReq]).then(([p, c]) => {
      if (!live || p.status !== "fulfilled") return;
      setLoaded({ key, item: p.value, comments: c.status === "fulfilled" ? c.value : null, commentsDone: true, error: null });
    });
    return () => {
      live = false;
    };
  }, [id, key, nonce]);

  // after posting, the page stays on screen while the fresh comments load — never a spinner in its place
  const current = loaded?.key === key || (posted && loaded?.key.startsWith(`${id}|`)) ? loaded : null;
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
  const keyboardUp = useKeyboardUp();

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      // the bar is see-through on iPhone (app/_layout.tsx headerTransparent): nothing to add above the keyboard
      keyboardVerticalOffset={avoidOffset({ headerHeight: insets.top + 44, headerSeeThrough: Platform.OS === "ios" })}
    >
      <ScrollView
        ref={scroll}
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
            {post.isOwner && !post.mature && (post.mediaKind === "video" || post.mediaKind === "image") ? (
              // 0363 (owner, 2026-12-19, "just like TikTok"): your own post becomes the ad — nothing to upload
              <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md }}>
                <Button label="Promote this post" icon="megaphone-outline" variant="outline" onPress={() => router.push({ pathname: "/promote", params: { post: post.id } })} />
              </View>
            ) : null}
            <View
              onLayout={(e) => {
                listTop.current = e.nativeEvent.layout.y;
              }}
              style={{
                paddingHorizontal: theme.spacing.lg,
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                paddingTop: theme.spacing.md,
              }}
            >
              {shownPoll ? (
                <View style={{ marginBottom: theme.spacing.md }}>
                  <PostPollCard key={`${shownPoll.id}:${pollNonce}`} poll={shownPoll} signedIn={signedIn} onNeedSignIn={() => router.push("/sign-in")} onEdit={() => setPollEditor(true)} onRemoved={() => setPollNonce((n) => n + 1)} />
                </View>
              ) : null}
              <AppText variant="heading">Comments</AppText>
              {!comments && current?.commentsDone === false ? (
                <ActivityIndicator style={{ marginVertical: theme.spacing.md }} color={theme.colors.textSecondary} />
              ) : !comments ? (
                <Notice tone="error">{"Comments couldn't load."}</Notice>
              ) : comments.comments.length ? (
                comments.comments.map((c) => (
                  <View
                    key={c.id}
                    onLayout={(e) => {
                      if (groupHas(c, posted)) scroll.current?.scrollTo({ y: Math.max(0, listTop.current + e.nativeEvent.layout.y - 12), animated: true });
                    }}
                  >
                    <CommentRow c={c} signedIn={signedIn} highlight={c.id === posted} onReply={setReplyTo} onQuote={setQuoted} />
                    {c.replies.map((r) => (
                      <CommentRow
                        key={r.id}
                        c={r}
                        reply
                        signedIn={signedIn}
                        highlight={r.id === posted}
                        onReply={() => setReplyTo(c)}
                        onQuote={setQuoted}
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
            paddingBottom: composerBottom(insets.bottom, keyboardUp, theme.spacing.sm),
            gap: theme.spacing.sm,
          }}
        >
          <CommentComposer
            signedIn={signedIn}
            canComment={!comments || comments.canComment}
            replyTo={replyTo}
            onCreatePoll={post.isOwner ? () => setPollEditor(true) : undefined}
            quoted={quoted}
            onCancelQuote={() => setQuoted(null)}
            onCancelReply={() => setReplyTo(null)}
            onSend={async (body, extras) => {
              const r = await getApi().addComment(String(id), body, replyTo?.id ?? null, extras);
              setReplyTo(null);
              setPosted(r.id);
              setTimeout(() => setPosted((p) => (p === r.id ? null : p)), POSTED_TINT_MS);
              setNonce((n) => n + 1);
            }}
          />
        </View>
      ) : null}
      {post?.isOwner ? (
        <PollComposerSheet
          visible={pollEditor}
          sendLabel={shownPoll ? "Replace poll" : "Add poll"}
          submit={async (question, options) => {
            await getApi().createPostPoll(post.id, { question, options });
          }}
          onClose={() => setPollEditor(false)}
          onSent={() => setPollNonce((n) => n + 1)}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}
