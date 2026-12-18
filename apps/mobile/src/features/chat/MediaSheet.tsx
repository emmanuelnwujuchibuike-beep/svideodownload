/**
 * "Media, links & files" — the chat options sheet's library of everything shared in one chat, as on the website
 * (GET /api/conversations/[id]/media): photos and videos in a grid (tap for full screen), links (open after the
 * leave warning) and files. Newest first; more load as you scroll.
 */
import type { ChatLinkItem, ChatMediaItem, ChatMediaTab } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, useWindowDimensions, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Icon } from "@/components/ui";
import { openExternal } from "@/features/links/leave";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { clock } from "./attach-rules";
import { FileCard, MediaViewer } from "./MessageParts";
import { itemName, MEDIA_TAB_EMPTY, MEDIA_TAB_LABELS, mergePage, openableLink, tilesFrom } from "./media-sheet-rules";

const TABS: ChatMediaTab[] = ["media", "links", "files"];
const COLS = 3;

export function MediaSheet({ visible, conversationId, onClose }: { visible: boolean; conversationId: string; onClose(): void }) {
  const [tab, setTab] = useState<ChatMediaTab>("media");
  return (
    <Sheet visible={visible} onClose={onClose} title="Media, links & files" tall>
      <Tabs tab={tab} onTab={setTab} />
      {visible ? <TabBody key={tab} conversationId={conversationId} tab={tab} /> : null}
    </Sheet>
  );
}

function Tabs({ tab, onTab }: { tab: ChatMediaTab; onTab(t: ChatMediaTab): void }) {
  const { theme } = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 2, marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.md, padding: 3, borderRadius: 12, backgroundColor: theme.colors.fill }}>
      {TABS.map((t) => {
        const on = t === tab;
        return (
          <Pressable
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onTab(t)}
            style={{ flex: 1, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: on ? theme.colors.background : theme.colors.transparent }}
          >
            <AppText variant="caption" style={{ fontWeight: on ? "700" : "500" }}>
              {MEDIA_TAB_LABELS[t]}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

type Row = ChatMediaItem | ChatLinkItem;

function TabBody({ conversationId, tab }: { conversationId: string; tab: ChatMediaTab }) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const [items, setItems] = useState<Row[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);

  /** Fetch one page (the caller marks it loading: the first load starts that way). */
  const load = (before: string | null, signal?: AbortSignal) => {
    getApi()
      .chatMedia(conversationId, tab, before, signal)
      .then(
        (page) => {
          setError(null);
          setItems((have) => mergePage<Row>(before ? (have ?? []) : [], page.items));
          setNext(page.nextBefore);
        },
        (e: unknown) => {
          if (signal?.aborted) return;
          setError(e instanceof Error && e.message ? e.message : "Couldn't load this right now.");
          setItems((have) => have ?? []);
        },
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const ctl = new AbortController();
    load(null, ctl.signal);
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one load per tab (the body is keyed by tab)
  }, [conversationId, tab]);

  if (items === null) return <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />;

  const more = () => {
    if (!next || loading) return;
    setLoading(true);
    load(next);
  };
  const empty = (
    <AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.lg }}>
      {error ?? MEDIA_TAB_EMPTY[tab]}
    </AppText>
  );
  const footer = loading ? <ActivityIndicator style={{ margin: theme.spacing.md }} color={theme.colors.textSecondary} /> : undefined;

  if (tab === "media") {
    const media = items as ChatMediaItem[];
    const tiles = tilesFrom(media);
    const size = Math.floor((width - theme.spacing.lg * 2 - (COLS - 1) * 2) / COLS);
    return (
      <>
        <FlatList
          data={media}
          numColumns={COLS}
          keyExtractor={(i) => i.id}
          columnWrapperStyle={{ gap: 2 }}
          contentContainerStyle={{ gap: 2, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg }}
          onEndReached={more}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={empty}
          ListFooterComponent={footer}
          renderItem={({ item, index }) => (
            <Pressable accessibilityRole="imagebutton" accessibilityLabel={item.kind === "video" ? `Video ${index + 1}` : `Photo ${index + 1}`} onPress={() => setViewing(index)} style={{ width: size, height: size, borderRadius: 6, overflow: "hidden", backgroundColor: theme.colors.fill }}>
              {item.thumbnailUrl || item.kind === "image" ? <Image source={{ uri: item.thumbnailUrl ?? item.url }} style={{ width: size, height: size }} /> : null}
              {item.kind === "video" ? (
                <View style={{ position: "absolute", left: 6, bottom: 5, flexDirection: "row", alignItems: "center", gap: 3 }}>
                  <Icon name="play" size={12} color={theme.colors.onMedia} />
                  {item.durationMs ? (
                    <AppText variant="caption" style={{ color: theme.colors.onMedia, fontWeight: "700" }}>
                      {clock(item.durationMs)}
                    </AppText>
                  ) : null}
                </View>
              ) : null}
            </Pressable>
          )}
        />
        <MediaViewer items={tiles} start={viewing} onClose={() => setViewing(null)} />
      </>
    );
  }

  if (tab === "links") {
    return (
      <FlatList
        data={items as ChatLinkItem[]}
        keyExtractor={(i) => i.id}
        onEndReached={more}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${item.host}. Opens outside Frenz.`}
            disabled={!openableLink(item)}
            onPress={() => void openExternal(item.url)}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: theme.spacing.lg, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}
          >
            <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name="link" size={20} color={theme.colors.accentInk} />
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong" numberOfLines={1}>
                {item.host}
              </AppText>
              <AppText variant="caption" tone="secondary" numberOfLines={1}>
                {item.url}
              </AppText>
            </View>
          </Pressable>
        )}
      />
    );
  }

  return (
    <FlatList
      data={items as ChatMediaItem[]}
      keyExtractor={(i) => i.id}
      onEndReached={more}
      onEndReachedThreshold={0.5}
      ListEmptyComponent={empty}
      ListFooterComponent={footer}
      contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.lg }}
      renderItem={({ item }) => <FileCard url={item.url} name={itemName(item)} sizeBytes={item.sizeBytes} mime={item.mimeType} mine={false} />}
    />
  );
}
