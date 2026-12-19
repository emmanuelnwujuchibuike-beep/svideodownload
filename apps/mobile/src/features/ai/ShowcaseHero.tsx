/**
 * The hero card at the top of an AI video page (owner 2026-12-19: "design this page like the website with hero videos
 * and image set by admin. Video or image hero card. Not just plain placeholder"). It shows the admin's Frenz AI
 * showcase slide for this tool (GET /api/v1/app/ai-showcase, the website's hero): the picture as the poster, its short
 * muted loop over it once the first frame draws, the chip in a glass pill, the headline with its accent line.
 * On iPhone the complimentary-video line rides on the card. Fails open: no slides, or the read fails, and the page
 * shows `fallback` (the plain line) as before.
 */
import type { AiShowcaseSlide } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText } from "@/components/ui";
import { onPlayer } from "@/features/video/player-pool";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { heroSlide } from "./hero-slide";

/** The slides, kept for the visit so the card is there at once on the next open. */
let cached: AiShowcaseSlide[] | null = null;

export function ShowcaseHero({ photoMode, line, fallback }: { photoMode: boolean; line?: string | null; fallback?: ReactNode }) {
  const [slides, setSlides] = useState<AiShowcaseSlide[] | null>(cached);
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .aiShowcase(ctl.signal)
      .then(
        (r) => {
          if (ctl.signal.aborted) return;
          cached = r.slides;
          setSlides(r.slides);
        },
        () => undefined, // fail open: the plain line stays
      );
    return () => ctl.abort();
  }, []);
  const slide = slides ? heroSlide(slides, photoMode) : null;
  if (!slide) return <>{fallback ?? null}</>;
  return <HeroCard slide={slide} line={line} />;
}

function HeroCard({ slide, line }: { slide: AiShowcaseSlide; line?: string | null }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View
      accessible
      accessibilityLabel={`${slide.title} ${slide.highlight}. ${slide.description}`}
      style={{ borderRadius: theme.radius.lg, overflow: "hidden", aspectRatio: 4 / 5, backgroundColor: c.mediaInk }}
    >
      {slide.image ? <Image source={{ uri: slide.image.lg }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      {slide.video ? <HeroLoop key={slide.video.url} uri={slide.video.url} /> : null}
      <LinearGradient colors={[c.transparent, c.mediaScrim]} start={{ x: 0.5, y: 0.35 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View style={{ position: "absolute", top: 14, left: 14 }}>
        <GlassSurface dark style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
          <AppText variant="caption" style={{ color: c.onMedia, fontFamily: theme.typography.bodyStrong.fontFamily }}>
            {slide.chip}
          </AppText>
        </GlassSurface>
      </View>
      <View style={{ position: "absolute", left: 18, right: 18, bottom: 18, gap: 6 }}>
        <AppText variant="title" style={{ color: c.onMedia }}>
          {slide.title}
        </AppText>
        {slide.highlight ? (
          <AppText variant="title" style={{ color: c.mediaAccent }}>
            {slide.highlight}
          </AppText>
        ) : null}
        {slide.description ? (
          <AppText variant="caption" style={{ color: c.onMediaMuted }} numberOfLines={3}>
            {slide.description}
          </AppText>
        ) : null}
        {line ? (
          <GlassSurface dark style={{ alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginTop: 4 }}>
            <AppText variant="caption" style={{ color: c.onMedia }}>
              {line}
            </AppText>
          </GlassSurface>
        ) : null}
      </View>
    </View>
  );
}

function loopSetup(p: Parameters<typeof onPlayer>[0]) {
  onPlayer(p, (x) => {
    x.muted = true;
    x.loop = true;
    x.play();
  });
}

/** The slide's short muted loop, hidden until its first frame draws so the poster never flashes black. */
function HeroLoop({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, loopSetup);
  const [framed, setFramed] = useState(false);
  return (
    <VideoView
      player={player}
      style={[StyleSheet.absoluteFill, { opacity: framed ? 1 : 0 }]}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      onFirstFrameRender={() => setFramed(true)}
    />
  );
}
