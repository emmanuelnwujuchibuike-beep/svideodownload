/**
 * A subscribed Exclusive album, sliding sideways in its stream card (exclusive-album.ts says when and why). Every item
 * comes from the opened-post read, so links are the server's short ones; only the slide on screen of the card on
 * screen plays its video, muted. Dots under it, and the card's counter follows the slide (`onSlide`).
 */
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useState } from "react";
import { FlatList, Image, StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { onPlayer } from "@/features/video/player-pool";
import { useTheme } from "@/theme/ThemeProvider";

import { slideAt, type AlbumItem } from "./exclusive-album";

function playWhen(player: VideoPlayer, on: boolean) {
  onPlayer(player, (p) => {
    if (on) p.play();
    else p.pause();
  });
}

function loopMuted(player: VideoPlayer) {
  onPlayer(player, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "mixWithOthers";
  });
}

function SlideVideo({ uri, playing }: { uri: string; playing: boolean }) {
  const player = useVideoPlayer(uri, loopMuted);
  const [framed, setFramed] = useState(false);
  useEffect(() => playWhen(player, playing), [player, playing]);
  return (
    <VideoView
      player={player}
      style={[StyleSheet.absoluteFill, { opacity: framed ? 1 : 0 }]}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      surfaceType="textureView"
      onFirstFrameRender={() => setFramed(true)}
    />
  );
}

export function AlbumPager({ items, active, onSlide }: { items: AlbumItem[]; active: boolean; onSlide(index: number): void }) {
  const { theme } = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [at, setAt] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== size.width || height !== size.height) setSize({ width, height });
  };
  const land = (x: number) => {
    const i = slideAt(x, size.width, items.length);
    setAt(i);
    onSlide(i);
  };
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {size.width ? (
        <FlatList
          horizontal
          pagingEnabled
          nestedScrollEnabled
          data={items}
          keyExtractor={(_, i) => String(i)}
          showsHorizontalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: size.width, offset: size.width * i, index: i })}
          onMomentumScrollEnd={(e) => land(e.nativeEvent.contentOffset.x)}
          renderItem={({ item, index }) => (
            <View style={{ width: size.width, height: size.height, backgroundColor: theme.colors.mediaInk }}>
              {item.kind === "video" ? <SlideVideo uri={item.url} playing={active && index === at} /> : <Image source={{ uri: item.url }} resizeMode="cover" style={StyleSheet.absoluteFill} />}
            </View>
          )}
        />
      ) : null}
      <View pointerEvents="none" style={{ position: "absolute", bottom: 12, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 }}>
        {items.map((_, i) => (
          <View key={i} style={{ width: i === at ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: i === at ? theme.colors.onMedia : theme.colors.onMediaMuted }} />
        ))}
      </View>
    </View>
  );
}
