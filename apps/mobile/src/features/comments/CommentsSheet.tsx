/**
 * Comments in a sheet from the bottom, over a reel (owner 2026-12-18: "put the comment sheet on the bottom of the
 * reels so the media doesn't zoom"). Opening the post page pushed a new screen and the reel shrank behind it; the
 * sheet slides up over the video instead, which keeps its size and keeps playing above it. The same comments and
 * the same box as the post page (CommentParts.tsx), from the website's routes.
 */
import type { CommentsResponse, FeedItem, PostComment } from "@frenzsave/sdk";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Notice } from "@/components/ui";
import { compactCount } from "@/lib/format";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { CommentComposer, CommentRow, groupHas, POSTED_TINT_MS } from "./CommentParts";

type Loaded = { key: string; data: CommentsResponse | null };

export function CommentsSheet({ item, signedIn, onClose, onPosted, onNeedSignIn }: { item: FeedItem | null; signedIn: boolean; onClose(): void; onPosted?(item: FeedItem): void; onNeedSignIn(): void }) {
  const { theme } = useTheme();
  const [nonce, setNonce] = useState(0);
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [quoted, setQuoted] = useState<PostComment | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // the comment you just posted: the list scrolls to it and tints it (owner 2026-12-19: "take me to the comment")
  const [posted, setPosted] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const postId = item?.id ?? null;
  const key = postId ? `${postId}|${nonce}` : "";

  useEffect(() => {
    if (!postId) return;
    let live = true;
    getApi()
      .comments(postId)
      .then(
        (data) => live && setLoaded({ key, data }),
        () => live && setLoaded({ key, data: null }),
      );
    return () => {
      live = false;
    };
  }, [postId, key]);

  // the last list stays on screen while a fresh one loads after posting, so it doesn't flash empty
  const current = loaded && item && loaded.key.startsWith(`${item.id}|`) ? loaded : null;
  const comments = current?.data ?? null;
  const count = item ? item.commentsCount : 0;

  return (
    <Sheet
      visible={!!item}
      tall
      // owner 2026-12-18: "Reels comment sheet at the bottom shouldn't be liquid glass" — an opaque card over the reel
      solid
      title={count ? `${compactCount(count)} ${count === 1 ? "comment" : "comments"}` : "Comments"}
      onClose={() => {
        setReplyTo(null);
        onClose();
      }}
    >
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md }} keyboardShouldPersistTaps="handled">
        {!current ? (
          <ActivityIndicator style={{ marginTop: theme.spacing.xl }} color={theme.colors.textSecondary} />
        ) : !comments ? (
          <Notice tone="error">{"Comments couldn't load."}</Notice>
        ) : comments.comments.length ? (
          comments.comments.map((c) => (
            <View
              key={c.id}
              onLayout={(e) => {
                if (groupHas(c, posted)) scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 8), animated: true });
              }}
            >
              <CommentRow c={c} signedIn={signedIn} highlight={c.id === posted} onReply={setReplyTo} onQuote={setQuoted} />
              {c.replies.map((r) => (
                <CommentRow key={r.id} c={r} reply signedIn={signedIn} highlight={r.id === posted} onReply={() => setReplyTo(c)} onQuote={setQuoted} />
              ))}
            </View>
          ))
        ) : (
          <AppText variant="callout" tone="secondary" style={{ textAlign: "center", paddingVertical: theme.spacing.xl }}>
            No comments yet.{comments.canComment ? " Start the conversation." : ""}
          </AppText>
        )}
      </ScrollView>
      {item ? (
        <View style={{ borderTopWidth: 1, borderTopColor: theme.colors.border, paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, gap: theme.spacing.sm }}>
          <CommentComposer
            signedIn={signedIn}
            canComment={!comments || comments.canComment}
            replyTo={replyTo}
            quoted={quoted}
            onCancelQuote={() => setQuoted(null)}
            onCancelReply={() => setReplyTo(null)}
            onNeedSignIn={() => {
              onClose();
              onNeedSignIn();
            }}
            onSend={async (body, extras) => {
              const r = await getApi().addComment(item.id, body, replyTo?.id ?? null, extras);
              setReplyTo(null);
              setPosted(r.id);
              setTimeout(() => setPosted((p) => (p === r.id ? null : p)), POSTED_TINT_MS);
              setNonce((n) => n + 1);
              onPosted?.(item);
            }}
          />
        </View>
      ) : null}
    </Sheet>
  );
}
