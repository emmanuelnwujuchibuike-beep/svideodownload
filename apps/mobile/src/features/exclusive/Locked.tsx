/**
 * Locked Exclusive posts, after the website (features/sub/exclusive-feed.tsx LockedPreviewCard, locked-reels.tsx):
 *
 * - LockedCard: edge to edge in the stream — the creator above, a square of the post's own BLURRED preview with the
 *   lock in the middle, glass chips, then the real price (Android) or "Price on inquiry", and the action.
 * - LockedReels: a tap opens it full screen, one locked post per page, swiped up and down like Reels and still blurred.
 *   Only the page on screen and its neighbours mount their media.
 *
 * Nothing is sold in the app (owner, 2026-12-19: no purchase on iPhone; Google Play's billing rules on Android), so the
 * action is Inquire (price on inquiry) or the creator's profile.
 */
import type { ExclusiveDiscoverCard, ExclusiveDiscoverCreator } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { Alert, FlatList, Image, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassButton } from "@/components/Glass";
import { reportExclusivePost } from "@/features/exclusive/report-exclusive";
import { AppText, Avatar, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { BlurredSlides } from "./BlurredSlides";
import { lockedKindLabel, priceLine, slidesOf, unlockLine } from "./exclusive-rules";

type Card = ExclusiveDiscoverCard & { blurLevel?: string };

/** Inquire opens the chat with the creator's auto message; otherwise their profile. */
function useCreatorAction(c: ExclusiveDiscoverCreator, before?: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const profile = () => {
    before?.();
    router.push({ pathname: "/u/[handle]", params: { handle: c.handle } });
  };
  const inquire = () => {
    setBusy(true);
    getApi()
      .inquire(c.id)
      .then(
        (r) => {
          before?.();
          router.push({ pathname: "/chat/[id]", params: { id: r.conversationId, title: c.name, avatar: c.avatarUrl ?? "", verified: c.verified ? "1" : "", handle: c.handle, other: c.id } });
        },
        (e: unknown) => Alert.alert("Couldn't start the chat", e instanceof Error && e.message ? e.message : "Try again in a moment."),
      )
      .finally(() => setBusy(false));
  };
  return { busy, profile, inquire };
}

function GlassChip({ icon, text }: { icon?: React.ComponentProps<typeof Icon>["name"]; text: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 30, paddingHorizontal: 11, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.colors.mediaGlassBorder, backgroundColor: theme.colors.mediaGlass }}>
      {icon ? <Icon name={icon} size={13} color={theme.colors.onMedia} /> : null}
      <AppText variant="caption" style={{ color: theme.colors.onMedia, fontSize: 12.5 }}>
        {text}
      </AppText>
    </View>
  );
}

/** The blurred square/page: every item, the lock in the middle and the chips. */
function LockedMedia({ card, creator, active, chipsTop = 14 }: { card: Card; creator: ExclusiveDiscoverCreator; active: boolean; chipsTop?: number }) {
  const { theme } = useTheme();
  const slides = slidesOf(card);
  const total = creator.totalPosts ?? null;
  return (
    <>
      {slides.length ? (
        <BlurredSlides slides={slides} level={card.blurLevel} active={active} />
      ) : card.coverUrl ? (
        // the creator's own public teaser, blurred all the same
        <Image source={{ uri: card.coverUrl }} blurRadius={24} resizeMode="cover" style={StyleSheet.absoluteFill} />
      ) : null}
      <LinearGradient pointerEvents="none" colors={[theme.colors.mediaScrimSoft, theme.colors.transparent, theme.colors.mediaScrim]} locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={{ position: "absolute", top: chipsTop, left: 14, right: 14, flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <GlassChip icon={card.hasVideo ? "film-outline" : "images-outline"} text={`${lockedKindLabel(card)}${card.mature ? " · 18+" : ""}`} />
        {total ? <GlassChip text={`1 / ${total.toLocaleString("en-US")}`} /> : null}
      </View>
      <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 }}>
        <View style={{ width: 66, height: 66, borderRadius: 33, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.mediaGlassBorder, backgroundColor: theme.colors.mediaGlass }}>
          <Icon name="lock-closed" size={26} color={theme.colors.onMedia} />
        </View>
        <AppText variant="title" style={{ color: theme.colors.onMedia }}>
          Subscribers only
        </AppText>
        <AppText variant="callout" style={{ color: theme.colors.onMedia, opacity: 0.9, marginTop: -6, textAlign: "center" }}>
          {unlockLine(total, creator.inquiry)}
        </AppText>
      </View>
    </>
  );
}

function ActionPill({ label, onPress, busy, light }: { label: string; onPress(): void; busy?: boolean; light?: boolean }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => ({ height: 52, paddingHorizontal: 26, borderRadius: theme.radius.pill, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: light ? theme.colors.onMedia : theme.colors.text, opacity: busy ? 0.6 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}
    >
      <AppText variant="button" style={{ color: light ? theme.colors.mediaInk : theme.colors.background }}>
        {label}
      </AppText>
      <Icon name="arrow-forward" size={16} color={light ? theme.colors.mediaInk : theme.colors.background} />
    </Pressable>
  );
}

export function LockedCard({ card, creator, active, onOpen }: { card: Card; creator: ExclusiveDiscoverCreator; active: boolean; onOpen(): void }) {
  const { theme } = useTheme();
  const { busy, profile, inquire } = useCreatorAction(creator);
  const price = priceLine(creator, Platform.OS);
  return (
    <View style={{ backgroundColor: theme.colors.surface, paddingTop: 12, borderBottomWidth: 8, borderBottomColor: theme.colors.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 10 }}>
        <View style={{ borderRadius: 24, padding: 2, backgroundColor: theme.colors.accent }}>
          <View style={{ borderRadius: 22, borderWidth: 2, borderColor: theme.colors.surface }}>
            <Avatar uri={creator.avatarUrl} size={38} label={creator.name} />
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            {creator.name}
            <AppText tone="secondary" variant="callout">
              {` · ${relativeTime(card.createdAt)}`}
            </AppText>
          </AppText>
          <Pressable accessibilityRole="link" onPress={profile} hitSlop={6}>
            <AppText variant="caption" style={{ color: theme.colors.accentInk }}>
              View profile
            </AppText>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Report this post" hitSlop={10} onPress={() => reportExclusivePost(card.id)}>
          <Icon name="ellipsis-horizontal" size={20} color={theme.colors.textSecondary} />
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${creator.name}'s locked post in Reels`} onPress={onOpen} style={{ aspectRatio: 1, width: "100%", overflow: "hidden", backgroundColor: theme.colors.mediaInk }}>
        <LockedMedia card={card} creator={creator} active={active} />
      </Pressable>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="title" numberOfLines={1}>
            {price ?? "Subscribers only"}
          </AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {creator.inquiry ? "Ask the creator about price and periods" : price ? "Doesn't renew automatically" : "Exclusive posts from this creator"}
          </AppText>
        </View>
        {creator.inquiry ? <ActionPill label="Inquire" onPress={inquire} busy={busy} /> : <ActionPill label="View" onPress={profile} />}
      </View>
    </View>
  );
}

function LockedPage({ card, creator, near, active, width, height, onClose }: { card: Card; creator: ExclusiveDiscoverCreator; near: boolean; active: boolean; width: number; height: number; onClose(): void }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { busy, profile, inquire } = useCreatorAction(creator, onClose);
  const price = priceLine(creator, Platform.OS);
  return (
    <View style={{ width, height, overflow: "hidden", backgroundColor: theme.colors.mediaInk }}>
      {near ? <LockedMedia card={card} creator={creator} active={active} chipsTop={insets.top + 60} /> : null}
      <View style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 24, gap: 14 }}>
        <Pressable accessibilityRole="link" onPress={profile} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ borderRadius: 22, borderWidth: 2, borderColor: theme.colors.onMediaMuted }}>
            <Avatar uri={creator.avatarUrl} size={40} label={creator.name} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="bodyStrong" numberOfLines={1} style={{ color: theme.colors.onMedia }}>
              {creator.name}
            </AppText>
            <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted }}>
              View profile
            </AppText>
          </View>
        </Pressable>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="title" numberOfLines={1} style={{ color: theme.colors.onMedia }}>
              {price ?? "Subscribers only"}
            </AppText>
            <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted }}>
              {creator.inquiry ? "Ask the creator about price and periods" : price ? "Doesn't renew automatically" : "Exclusive posts from this creator"}
            </AppText>
          </View>
          {creator.inquiry ? <ActionPill label="Inquire" onPress={inquire} busy={busy} light /> : <ActionPill label="View" onPress={profile} light />}
        </View>
      </View>
    </View>
  );
}

/** Pages either side of the one on screen that keep their media mounted. */
const NEAR = 1;

export function LockedReels({ cards, creators, startId, onClose }: { cards: Card[]; creators: Record<string, ExclusiveDiscoverCreator>; startId: string | null; onClose(): void }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const list = cards.filter((c) => creators[c.creatorId]);
  const start = Math.max(0, list.findIndex((c) => c.id === startId));
  const [at, setAt] = useState(start);
  const [opened, setOpened] = useState(startId);
  // a new tap opens on its own post
  if (startId !== opened) {
    setOpened(startId);
    setAt(start);
  }
  return (
    <Modal visible={!!startId} animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={onClose}>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }}>
        {startId ? (
          <FlatList
            data={list}
            keyExtractor={(c) => c.id}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            initialScrollIndex={start}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
            onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.y / height))}
            windowSize={3}
            renderItem={({ item, index }) => <LockedPage card={item} creator={creators[item.creatorId]!} near={Math.abs(index - at) <= NEAR} active={index === at} width={width} height={height} onClose={onClose} />}
          />
        ) : null}
        <View style={{ position: "absolute", top: insets.top + 8, left: 16 }}>
          <GlassButton icon="close" dark accessibilityLabel="Close" onPress={onClose} />
        </View>
        {cards[at] ? (
          <View style={{ position: "absolute", top: insets.top + 8, right: 16 }}>
            <GlassButton icon="flag-outline" dark accessibilityLabel="Report this post" onPress={() => reportExclusivePost(cards[at]!.id)} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
