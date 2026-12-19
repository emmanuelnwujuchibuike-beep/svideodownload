/**
 * A post's comments, shared by the post page (app/post/[id].tsx) and the Reels comment sheet
 * (features/comments/CommentsSheet.tsx): one comment as the website draws it, and the box you write in. Who may
 * comment is the server's answer (`canComment`), not the app's guess.
 */
import { FrenzsaveError, type CommentExtras, type PostComment } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useVideoPlayer, VideoView } from "expo-video";
import { ActivityIndicator, Alert, Image, Keyboard, Pressable, StyleSheet, TextInput, View } from "react-native";

import { AppText, Avatar, Button, Icon, Notice } from "@/components/ui";
import { VoiceBubble } from "@/features/chat/MessageParts";
import { VoiceRecorder } from "@/features/chat/VoiceRecorder";
import { pickMedia, uploadFile, type PickedMedia } from "@/features/create/upload";
import { REPORT_REASONS } from "@/features/chat/options-spec";
import { CommentGift } from "@/features/gift/CommentGift";
import { getApi } from "@/lib/api";
import { compactCount, relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { currentPlace } from "@/features/chat/send-files";

import { COMMENT_VOICE_MAX_MS, isVideoStickerId, stickerGlyph } from "./comment-stickers";
import { canSendWith, insertMention, mentionQuery, moodOf, placeLine, toolExtras } from "./comment-tools";
import { AssistPanel, AttachedChip, MentionList, MoodChips, ToolChip } from "./ComposerTools";
import { likedNext, QUICK_EMOJI } from "./comment-state";
import { StickerPanel } from "./StickerPanel";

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
  onQuote,
}: {
  c: PostComment;
  reply?: boolean;
  onReply(c: PostComment): void;
  /** Quote reply (the website's ⋯ › Quote): absent, no Quote action. */
  onQuote?(c: PostComment): void;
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
        {moodOf(c.mood) ? (
          <View style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, height: 22, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft }}>
            <AppText variant="caption" style={{ color: theme.colors.accentInk, fontSize: 12 }}>
              {moodOf(c.mood)!.emoji} {moodOf(c.mood)!.label}
            </AppText>
          </View>
        ) : null}
        {c.quotedComment ? (
          <View accessibilityLabel={`Quoting ${c.quotedComment.author?.displayName ?? "a comment"}`} style={{ borderLeftWidth: 3, borderLeftColor: theme.colors.accent, paddingLeft: 8, paddingVertical: 2, gap: 1 }}>
            <AppText variant="caption" style={{ fontFamily: theme.typography.bodyStrong.fontFamily }} numberOfLines={1}>
              {c.quotedComment.author?.displayName || (c.quotedComment.author?.handle ? `@${c.quotedComment.author.handle}` : "Comment")}
            </AppText>
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              {c.quotedComment.bodySnippet || "A sticker or attachment"}
            </AppText>
          </View>
        ) : null}
        {c.body ? <AppText variant="callout">{c.body}</AppText> : null}
        {c.location ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon name="location" size={14} color={theme.colors.accentInk} />
            <AppText variant="caption" style={{ color: theme.colors.accentInk, flexShrink: 1 }} numberOfLines={1}>
              {placeLine(c.location)}
            </AppText>
          </View>
        ) : null}
        {c.gift ? <CommentGift gift={c.gift} /> : null}
        <CommentAttachment c={c} signedIn={signedIn} />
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
        {!c.body && !c.imageUrl && !c.gift && !c.location && !hasAttachment(c) ? (
          <AppText variant="caption" tone="secondary">
            Shared a place.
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
          {onQuote && signedIn ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Quote ${name}'s comment`} hitSlop={6} onPress={() => onQuote(c)}>
              <AppText variant="caption" style={{ color: theme.colors.textSecondary, fontFamily: theme.typography.bodyStrong.fontFamily }}>
                Quote
              </AppText>
            </Pressable>
          ) : null}
          {signedIn && !c.canDelete ? (
            // Report on every comment that isn't yours (Community Guidelines; App Store 1.2)
            <Pressable accessibilityRole="button" accessibilityLabel={`Report ${name}'s comment`} hitSlop={6} onPress={() => reportComment(c.id)}>
              <AppText variant="caption" style={{ color: theme.colors.textSecondary, fontFamily: theme.typography.bodyStrong.fontFamily }}>
                Report
              </AppText>
            </Pressable>
          ) : null}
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


/** Report a comment: pick a reason, and it goes to the moderation team (/api/report). */
function reportComment(id: string) {
  Alert.alert("Report comment", "Why are you reporting it?", [
    ...REPORT_REASONS.map((reason) => ({
      text: reason,
      onPress: () =>
        void getApi()
          .report("comment", id, reason)
          .then(
            () => Alert.alert("Reported", "Thanks — our team will review it."),
            (e: unknown) => Alert.alert("Not sent", messageFor(e, "Try again.")),
          ),
    })),
    { text: "Cancel", style: "cancel" as const },
  ]);
}

const hasAttachment = (c: PostComment) => !!(c.sticker || c.voiceUrl || c.videoUrl);

/** A comment's sticker (emoji or video), voice note or video reply. Long-press a sticker to keep it. */
function CommentAttachment({ c, signedIn }: { c: PostComment; signedIn: boolean }) {
  const { theme } = useTheme();
  const glyph = stickerGlyph(c.sticker);
  const keep = c.sticker
    ? () => {
        if (!signedIn) return;
        void getApi()
          .saveSticker(c.sticker!, true)
          .then(
            () => Alert.alert("Sticker saved", "Find it under Mine in your stickers."),
            (e: unknown) => Alert.alert("Not saved", messageFor(e, "Try again.")),
          );
      }
    : undefined;
  return (
    <>
      {glyph ? (
        <Pressable accessibilityRole="image" accessibilityLabel="Sticker. Long-press to save it." onLongPress={keep}>
          <AppText style={{ fontSize: 56, lineHeight: 66 }}>{glyph}</AppText>
        </Pressable>
      ) : null}
      {isVideoStickerId(c.sticker) && c.stickerMedia ? (
        <Pressable accessibilityRole="image" accessibilityLabel="Video sticker. Long-press to save it." onLongPress={keep}>
          <StickerClip uri={c.stickerMedia.videoUrl} poster={c.stickerMedia.posterUrl} />
        </Pressable>
      ) : null}
      {c.voiceUrl ? (
        <View style={{ alignSelf: "flex-start", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: theme.colors.fill, maxWidth: 280 }}>
          <VoiceBubble url={c.voiceUrl} durationMs={c.voiceDurationMs ?? null} waveform={c.voiceWaveform ?? null} mine={false} />
        </View>
      ) : null}
      {c.videoUrl ? <VideoReply uri={c.videoUrl} poster={c.videoThumbnailUrl ?? null} /> : null}
    </>
  );
}

/** A video sticker: a small silent loop, like the website. */
function StickerClip({ uri, poster }: { uri: string; poster: string }) {
  const { theme } = useTheme();
  const player = useVideoPlayer({ uri, useCaching: true }, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return (
    <View style={{ width: 110, height: 110, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill }}>
      <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />
    </View>
  );
}

/** A video reply: its picture until tapped, then it plays with controls (no player until then). */
function VideoReply({ uri, poster }: { uri: string; poster: string | null }) {
  const { theme } = useTheme();
  const [on, setOn] = useState(false);
  return (
    <View style={{ width: 150, height: 200, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.mediaInk }}>
      {on ? (
        <PlayingReply uri={uri} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Play video reply" onPress={() => setOn(true)} style={StyleSheet.absoluteFill}>
          {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
          <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <Icon name="play-circle" size={42} color={theme.colors.onGradient} />
          </View>
        </Pressable>
      )}
    </View>
  );
}

function PlayingReply({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (p) => p.play());
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls allowsPictureInPicture={false} />;
}

/** What one send carries: words, and optionally a sticker, a picture or a voice note (CommentExtras). */
export type CommentSend = (body: string, extras?: CommentExtras) => Promise<void>;

/**
 * The box you write a comment in (the website's composer): words with quick emoji, and beside them a sticker panel
 * (emoji stickers, your video stickers, Make a sticker), a picture from your photos and a voice note. A sticker or a
 * voice note is sent at once as its own comment; a picture goes with the words. After a send the box clears and the
 * keyboard goes down, and the list takes you to it.
 */
export function CommentComposer({
  signedIn,
  canComment,
  replyTo,
  onCancelReply,
  onSend,
  onNeedSignIn,
  quoted,
  onCancelQuote,
  onCreatePoll,
}: {
  /** Where "Sign in to comment" goes; the sheet closes itself first. Default: the sign-in page. */
  onNeedSignIn?(): void;
  /** Quote reply: the comment being quoted (any on the post), and how to drop it. */
  quoted?: PostComment | null;
  onCancelQuote?(): void;
  /** The post's owner adds a poll (the post page); absent, no Poll tool. */
  onCreatePoll?(): void;
  signedIn: boolean;
  canComment: boolean;
  replyTo: PostComment | null;
  onCancelReply(): void;
  onSend: CommentSend;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [picture, setPicture] = useState<PickedMedia | null>(null);
  const [panel, setPanel] = useState<"none" | "stickers" | "tools" | "mood" | "assist">("none");
  const [mood, setMood] = useState<string | null>(null);
  const [place, setPlace] = useState<{ lat: number; lng: number; label: string | null } | null>(null);
  const [locating, setLocating] = useState(false);
  const attached = { mood, place, quotedId: quoted?.id ?? null };
  const mention = mentionQuery(draft);
  const ready = canSendWith(draft, attached, !!picture);
  const [recording, setRecording] = useState(false);

  const landed = () => {
    // owner 2026-12-19: "it should immediately take me to the comment not stuck in placeholder like am still typing"
    input.current?.blur();
    Keyboard.dismiss();
  };
  async function deliver(body: string, extras?: CommentExtras): Promise<boolean> {
    setSending(true);
    setSendError(null);
    try {
      await onSend(body, extras);
      landed();
      return true;
    } catch (e) {
      setSendError(messageFor(e, "Your comment didn't post. Try again."));
      return false;
    } finally {
      setSending(false);
    }
  }
  async function send() {
    const body = draft.trim();
    if (!ready) return;
    let imageUrl: string | undefined;
    if (picture) {
      setSending(true);
      try {
        imageUrl = await uploadFile(picture.uri, picture.mime, "image", undefined, picture.sizeBytes);
      } catch {
        setSending(false);
        setSendError("The picture didn't upload. Try again.");
        return;
      }
    }
    if (await deliver(body, { ...toolExtras(attached), ...(imageUrl ? { imageUrl } : {}) })) {
      setDraft("");
      setPicture(null);
      setMood(null);
      setPlace(null);
      onCancelQuote?.();
    }
  }
  async function sharePlace() {
    setSendError(null);
    setLocating(true);
    try {
      const p = await currentPlace();
      setPlace({ lat: p.lat, lng: p.lng, label: p.label });
      setPanel("none");
    } catch (e) {
      setSendError(e instanceof Error && e.message ? e.message : "Your location couldn't be found.");
    } finally {
      setLocating(false);
    }
  }
  async function addPicture() {
    setSendError(null);
    try {
      const picked = await pickMedia({ source: "library", filter: "image", max: 1 });
      if (picked?.[0]) setPicture(picked[0]);
    } catch (e) {
      setSendError(e instanceof Error && e.message ? e.message : "Your photos couldn't be opened.");
    }
  }
  const tool = (icon: React.ComponentProps<typeof Icon>["name"], label: string, onPress: () => void, active = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} disabled={sending} onPress={onPress} style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: active ? theme.colors.accentSoft : theme.colors.transparent, opacity: pressed || sending ? 0.6 : 1 })}>
      <Icon name={icon} size={21} color={active ? theme.colors.accentInk : theme.colors.textSecondary} />
    </Pressable>
  );

  if (!signedIn) {
    return (
      <>
        {sendError ? <Notice tone="error">{sendError}</Notice> : null}
        <Button label="Sign in to comment" onPress={onNeedSignIn ?? (() => router.push("/sign-in"))} />
      </>
    );
  }
  if (!canComment) {
    return (
      <AppText variant="caption" tone="secondary" style={{ textAlign: "center", paddingVertical: theme.spacing.sm }}>
        Comments are limited on this post.
      </AppText>
    );
  }
  return (
    <>
      {sendError ? <Notice tone="error">{sendError}</Notice> : null}
      {replyTo ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <AppText variant="caption" tone="secondary" style={{ flex: 1 }}>
            Replying to @{replyTo.author?.handle ?? "comment"}
          </AppText>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel reply" hitSlop={8} onPress={onCancelReply}>
            <Icon name="close" size={16} color={theme.colors.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      {recording ? (
        <VoiceRecorder
          solid
          maxMs={COMMENT_VOICE_MAX_MS}
          onCancel={() => setRecording(false)}
          onError={(m) => (setRecording(false), setSendError(m))}
          onSend={(a) => {
            setRecording(false);
            setSending(true);
            void uploadFile(a.uri, a.mime, "audio", undefined, 0, "m4a").then(
              (voiceUrl) => void deliver("", { voiceUrl, voiceDurationMs: a.durationMs, voiceWaveform: a.waveform ?? null }),
              () => {
                setSending(false);
                setSendError("The voice note didn't upload. Try again.");
              },
            );
          }}
        />
      ) : (
        <>
          <View accessibilityLabel="Quick emoji" style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 }}>
            {QUICK_EMOJI.map((e) => (
              <Pressable key={e} accessibilityRole="button" accessibilityLabel={`Add ${e}`} hitSlop={4} onPress={() => setDraft((d) => d + e)} style={({ pressed }) => ({ padding: 2, transform: [{ scale: pressed ? 1.25 : 1 }] })}>
                <AppText style={{ fontSize: 24 }}>{e}</AppText>
              </Pressable>
            ))}
          </View>
          {picture ? (
            <View style={{ alignSelf: "flex-start" }}>
              <Image source={{ uri: picture.uri }} style={{ width: 72, height: 72, borderRadius: theme.radius.md }} accessibilityLabel="Picture to send" />
              <Pressable accessibilityRole="button" accessibilityLabel="Remove picture" hitSlop={6} onPress={() => setPicture(null)} style={{ position: "absolute", top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.text }}>
                <Icon name="close" size={13} color={theme.colors.background} />
              </Pressable>
            </View>
          ) : null}
          {quoted || mood || place ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs }}>
              {quoted ? <AttachedChip text={`Quoting @${quoted.author?.handle ?? "comment"}: ${quoted.body || "a comment"}`} removeLabel="Stop quoting" onRemove={() => onCancelQuote?.()} /> : null}
              {mood ? <AttachedChip text={`${moodOf(mood)?.emoji ?? ""} ${moodOf(mood)?.label ?? ""}`} removeLabel="Remove mood" onRemove={() => setMood(null)} /> : null}
              {place ? <AttachedChip text={`📍 ${placeLine(place)}`} removeLabel="Remove location" onRemove={() => setPlace(null)} /> : null}
            </View>
          ) : null}
          {mention ? <MentionList query={mention} onPick={(h) => setDraft((d) => insertMention(d, h))} /> : null}
          {panel === "tools" || panel === "mood" ? (
            <View style={{ gap: theme.spacing.sm }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs }}>
                <ToolChip icon="pricetag-outline" label="Mood" active={panel === "mood" || !!mood} onPress={() => setPanel((p) => (p === "mood" ? "tools" : "mood"))} />
                <ToolChip icon="create-outline" label="Write with AI" onPress={() => setPanel("assist")} />
                <ToolChip icon="location-outline" label="Location" active={!!place} busy={locating} onPress={() => void sharePlace()} />
                {onCreatePoll ? <ToolChip icon="stats-chart-outline" label="Poll" onPress={() => (setPanel("none"), onCreatePoll())} /> : null}
              </View>
              {panel === "mood" ? <MoodChips value={mood} onPick={(m) => (setMood(m), setPanel("none"))} /> : null}
            </View>
          ) : null}
          {panel === "assist" ? <AssistPanel draft={draft} onUse={setDraft} onClose={() => setPanel("none")} /> : null}
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.xs }}>
            {tool("happy-outline", panel === "stickers" ? "Hide stickers" : "Stickers", () => {
              Keyboard.dismiss();
              setPanel((p) => (p === "stickers" ? "none" : "stickers"));
            }, panel === "stickers")}
            {tool("image-outline", "Add a picture", () => void addPicture())}
            {tool("add-circle-outline", panel === "tools" || panel === "mood" ? "Hide more tools" : "More: mood, AI, location", () => {
              Keyboard.dismiss();
              setPanel((p) => (p === "tools" || p === "mood" ? "none" : "tools"));
            }, panel === "tools" || panel === "mood")}
            <TextInput
              ref={input}
              accessibilityLabel="Write a comment"
              placeholder={replyTo ? "Write a reply…" : "Add a comment…"}
              placeholderTextColor={theme.colors.textSecondary}
              value={draft}
              onChangeText={setDraft}
              onFocus={() => setPanel((p) => (p === "assist" ? p : "none"))}
              multiline
              maxLength={1000}
              style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.fill, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
            />
            {ready ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Post comment"
                disabled={sending}
                onPress={() => void send()}
                // owner: buttons are solid violet
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent, opacity: sending ? 0.5 : 1 }}
              >
                {sending ? <ActivityIndicator size="small" color={theme.colors.onGradient} /> : <Icon name="arrow-up" size={20} color={theme.colors.onGradient} />}
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Record a voice comment" disabled={sending} onPress={() => (setPanel("none"), setRecording(true))} style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent, opacity: sending ? 0.5 : 1 }}>
                {sending ? <ActivityIndicator size="small" color={theme.colors.onGradient} /> : <Icon name="mic" size={20} color={theme.colors.onGradient} />}
              </Pressable>
            )}
          </View>
          {panel === "stickers" ? (
            <StickerPanel
              signedIn={signedIn}
              onPick={(sticker) => {
                setPanel("none");
                void deliver("", { sticker });
              }}
            />
          ) : null}
        </>
      )}
    </>
  );
}
