/**
 * The Sponsored card in the Feed — a campaign an advertiser runs on Frenz itself (features/ads/self-ads.ts), or, with
 * none live, one of Frenz's own feature cards. Clearly labelled "Sponsored" with the advertiser's name; the advertiser's
 * link opens only after the "You're leaving Frenz" notice. An impression is the website's rule: at least half on screen
 * for one continuous second (the Feed's viewability watcher sets `seen`), once per card.
 */
import { useEventListener } from "expo";
import { useRouter, type Href } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { Image, Pressable, View } from "react-native";

import { AppText, Button, Icon, type IconName } from "@/components/ui";
import { openExternal } from "@/features/links/leave";
import { useTheme } from "@/theme/ThemeProvider";

import { trackAd, trackHouse } from "./ad-events";
import { FEED_PAGE, houseSlot, promotedCta, promotedStopAt, type HousePromo, type SelfAd } from "./self-ads";

const ratioOf = (ad: SelfAd) => Math.min(16 / 9, Math.max(4 / 5, ad.w && ad.h ? ad.w / ad.h : 1));
function quiet(p: VideoPlayer) {
  p.muted = true;
  p.loop = true;
  p.timeUpdateEventInterval = 0.25;
}
function restart(p: VideoPlayer) {
  p.currentTime = 0;
}
function run(p: VideoPlayer, on: boolean) {
  if (on) p.play();
  else p.pause();
}

function AdVideo({ ad, playing }: { ad: SelfAd; playing: boolean }) {
  const player = useVideoPlayer(ad.media, quiet);
  const poster = ad.thumb;
  const [framed, setFramed] = useState(false);
  useEffect(() => run(player, playing), [player, playing]);
  // 0363: a promoted post plays its first part, then starts over (the website's rule)
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const stop = promotedStopAt(ad, player.duration);
    if (stop !== null && currentTime >= stop) restart(player);
  });
  return (
    <View style={{ flex: 1 }}>
      <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} onFirstFrameRender={() => setFramed(true)} />
      {poster && !framed ? <Image source={{ uri: poster }} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover" /> : null}
    </View>
  );
}

export function FeedAd({ ad, seen, playing }: { ad: SelfAd; seen: boolean; playing: boolean }) {
  const { theme } = useTheme();
  const router = useRouter();
  const cta = promotedCta(ad);
  const counted = useRef(false);
  useEffect(() => {
    if (!seen || counted.current) return;
    counted.current = true;
    trackAd(ad.c, ad.cr, "impression", FEED_PAGE);
  }, [seen, ad.c, ad.cr]);
  const visit = () => {
    trackAd(ad.c, ad.cr, "click", FEED_PAGE);
    // 0363: a promoted post is a Frenz post — it opens here, not in the browser, and there is no "leaving Frenz" notice
    if (ad.post) router.push(`/post/${ad.post}` as Href);
    else void openExternal(ad.url, { system: true, why: `A Sponsored post from ${ad.sponsor}.` });
  };
  const still = ad.mediaType === "slides" ? (ad.slides?.[0] ?? ad.thumb) : ad.mediaType === "image" ? ad.media : null;
  return (
    <View style={{ marginBottom: theme.spacing.lg, gap: theme.spacing.sm }} accessibilityLabel={`Sponsored by ${ad.sponsor}`}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, paddingHorizontal: theme.spacing.lg }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
          <Icon name="megaphone-outline" size={18} color={theme.colors.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            {ad.sponsor}
          </AppText>
          <AppText variant="caption" tone="secondary">
            Sponsored
          </AppText>
        </View>
      </View>
      {ad.mediaType !== "link" ? (
        <Pressable onPress={visit} accessibilityRole="link" accessibilityLabel={ad.headline ?? `Visit ${ad.sponsor}`} style={{ width: "100%", aspectRatio: ratioOf(ad), backgroundColor: theme.colors.fill }}>
          {ad.mediaType === "video" ? <AdVideo ad={ad} playing={playing} /> : still ? <Image source={{ uri: still }} style={{ flex: 1 }} resizeMode="cover" /> : null}
          {cta ? (
            <View pointerEvents="none" style={{ position: "absolute", left: theme.spacing.sm, bottom: theme.spacing.sm, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.colors.mediaGlassBorder, backgroundColor: theme.colors.mediaScrim }}>
              <AppText variant="caption" style={{ color: theme.colors.onMedia, fontWeight: "600" }}>
                {cta}
              </AppText>
              <Icon name="chevron-forward" size={12} color={theme.colors.onMedia} />
            </View>
          ) : null}
        </Pressable>
      ) : null}
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.xs }}>
        {ad.headline ? <AppText variant="bodyStrong">{ad.headline}</AppText> : null}
        {ad.body ? (
          <AppText variant="callout" tone="secondary" numberOfLines={3}>
            {ad.body}
          </AppText>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: theme.spacing.lg }}>
        <Button size="sm" variant="outline" label={cta ?? "Learn more"} icon={cta ? "play-circle-outline" : "open-outline"} onPress={visit} />
      </View>
    </View>
  );
}

export function HouseCard({ promo, seen }: { promo: HousePromo; seen: boolean }) {
  const { theme } = useTheme();
  const router = useRouter();
  const counted = useRef(false);
  const slot = houseSlot(promo.id);
  useEffect(() => {
    if (!seen || counted.current) return;
    counted.current = true;
    trackHouse(slot, "impression");
  }, [seen, slot]);
  return (
    <View style={{ marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.lg, padding: theme.spacing.lg, gap: theme.spacing.sm, borderRadius: theme.radius.lg, backgroundColor: theme.colors.fill }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.xs }}>
        <Icon name={promo.icon as IconName} size={16} color={theme.colors.accentInk} />
        <AppText variant="caption" tone="secondary">
          From Frenz
        </AppText>
      </View>
      <AppText variant="bodyStrong">{promo.title}</AppText>
      <AppText variant="callout" tone="secondary">
        {promo.body}
      </AppText>
      <View style={{ alignSelf: "flex-start" }}>
        <Button
          size="sm"
          variant="outline"
          label={promo.cta}
          onPress={() => {
            trackHouse(slot, "click");
            router.push(promo.route as Href);
          }}
        />
      </View>
    </View>
  );
}
