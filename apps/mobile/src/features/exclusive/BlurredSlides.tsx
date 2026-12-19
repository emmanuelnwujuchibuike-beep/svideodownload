/**
 * A locked Exclusive post, every item of it, BLURRED (website features/sub/blurred-slides.tsx). Each slide is the
 * item's own tiny still (20 px) or clip (24–48 px wide) from the server — nothing in either to un-blur, so the blur
 * on screen is the look the creator chose, never the gate. An album slides sideways with dots under it and moves on
 * by itself every SLIDE_MS while the card is on screen; a finger on it holds the show. Only the slide on screen of
 * the card on screen plays its clip.
 */
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { FlatList, Image, StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";

import { blurRadiusFor, SLIDE_MS } from "./exclusive-rules";

type Slide = { kind: "image" | "video"; blurUrl?: string; blurVideoUrl?: string };

function playWhen(player: VideoPlayer, on: boolean) {
  if (on) player.play();
  else player.pause();
}

function Clip({ uri, playing }: { uri: string; playing: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "mixWithOthers";
  });
  useEffect(() => playWhen(player, playing), [player, playing]);
  // a 24 px clip drawn full size is soft by itself: the scaling is the blur
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} surfaceType="textureView" />;
}

function SlideView({ s, width, height, playing, radius }: { s: Slide; width: number; height: number; playing: boolean; radius: number }) {
  return (
    <View style={{ width, height }}>
      {s.blurUrl ? <Image source={{ uri: s.blurUrl }} blurRadius={radius} resizeMode="cover" style={StyleSheet.absoluteFill} /> : null}
      {s.kind === "video" && s.blurVideoUrl ? <Clip uri={s.blurVideoUrl} playing={playing} /> : null}
    </View>
  );
}

export function BlurredSlides({ slides, level, active }: { slides: Slide[]; level?: string; active: boolean }) {
  const { theme } = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [at, setAt] = useState(0);
  const [holding, setHolding] = useState(false);
  const list = useRef<FlatList<Slide>>(null);
  const many = slides.length > 1;
  const radius = blurRadiusFor(level);

  // the show: on to the next item every SLIDE_MS, wrapping to the first, while on screen and not held
  useEffect(() => {
    if (!many || !active || holding || !size.width) return;
    const t = setTimeout(() => {
      const next = (at + 1) % slides.length;
      list.current?.scrollToOffset({ offset: next * size.width, animated: next !== 0 });
      setAt(next);
    }, SLIDE_MS);
    return () => clearTimeout(t);
  }, [many, active, holding, at, slides.length, size.width]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width !== size.width || height !== size.height) setSize({ width, height });
  };

  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {size.width ? (
        <FlatList
          ref={list}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          scrollEnabled={many}
          data={slides}
          keyExtractor={(_, i) => String(i)}
          showsHorizontalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: size.width, offset: size.width * i, index: i })}
          onTouchStart={() => setHolding(true)}
          onTouchEnd={() => setHolding(false)}
          onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / size.width))}
          renderItem={({ item, index }) => <SlideView s={item} width={size.width} height={size.height} playing={active && index === at} radius={radius} />}
        />
      ) : null}
      {many ? (
        <View pointerEvents="none" style={{ position: "absolute", bottom: 12, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 }}>
          {slides.map((_, i) => (
            <View key={i} style={{ width: i === at ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: i === at ? theme.colors.onMedia : theme.colors.onMediaMuted }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
