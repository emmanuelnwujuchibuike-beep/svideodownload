/**
 * The reward ad before a free save (0365, owner 2026-12-19: "AdMob, then Frenz campaigns"). Opened by
 * features/rewards/reward-gate.ts with what the server said to play:
 *
 *   1. Google AdMob's rewarded ad, when the admin set this platform's unit and the build carries AdMob (admob.ts);
 *   2. else the Frenz ad-platform video campaign the server picked — full screen, "Reward in Ns", then Continue;
 *   3. else no ad (the server only grants that when it offered no campaign).
 *
 * The server grants the reward (POST /api/v1/app/reward/complete), never this screen: closing before the countdown
 * ends cancels the save. Impressions and taps on a Frenz campaign are counted like the Feed's (track_ad_events).
 */
import { FrenzsaveError, type RewardAdSource } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Button } from "@/components/ui";
import { trackAd } from "@/features/ads/ad-events";
import { openExternal } from "@/features/links/leave";
import { ADMOB_IN_APP, showAdmobRewarded } from "@/features/rewards/admob";
import { completeWithRetry, nextRewardStep, secondsLeft, type RewardStep } from "@/features/rewards/reward-flow";
import { pendingReward, settleReward } from "@/features/rewards/reward-gate";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const AD_PAGE = "reward";
const retryOf = (e: unknown) => (e instanceof FrenzsaveError && e.code === "conflict" && (e.details as { reason?: string } | undefined)?.reason !== "expired" ? ((e.details as { retryAfter?: number }) ?? {}) : null);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export default function RewardAd() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const [pending] = useState(pendingReward);
  const [failed, setFailed] = useState<Set<RewardAdSource>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const settled = useRef(false);

  const finish = (r: Parameters<typeof settleReward>[0]) => {
    if (settled.current) return;
    settled.current = true;
    settleReward(r);
    if (router.canGoBack()) router.back();
  };
  // a back gesture or the screen closing any other way: the save is cancelled
  useEffect(() => () => {
    if (!settled.current) settleReward({ ok: false, cancelled: true });
  }, []);

  const step: RewardStep | null = pending ? nextRewardStep(pending.view, ADMOB_IN_APP, failed) : null;

  /** Ask the server to grant what played. */
  async function grant(source: RewardAdSource, campaignId?: string) {
    if (!pending) return;
    const id = await completeWithRetry(() => getApi().rewardComplete({ sessionId: pending.view.sessionId, source, campaignId }), retryOf, wait);
    if (id) finish({ ok: true, reward: id });
    else setError("The ad didn't finish. Close this and tap Save again.");
  }

  // AdMob and "no ad" need no screen of their own
  useEffect(() => {
    if (!pending || !step || error) return;
    if (step.kind === "none") void Promise.resolve().then(() => grant("none"));
    if (step.kind === "admob") {
      void showAdmobRewarded(step.unit, { userId: auth.session?.user.id ?? "", sessionId: pending.view.sessionId }).then((r) => {
        if (r === "earned") void grant("admob");
        else if (r === "no_fill") setFailed((f) => new Set(f).add("admob"));
        else finish({ ok: false, cancelled: true });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.kind]);

  if (!pending) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center", padding: 24 }]}>
        <AppText style={{ color: theme.colors.onMedia }}>Nothing to play. Tap Save again.</AppText>
        <View style={{ height: 16 }} />
        <Button label="Close" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.colors.mediaInk }]}>
      {step?.kind === "campaign" && !error ? (
        <CampaignAd
          campaign={step.campaign}
          onFailed={() => setFailed((f) => new Set(f).add("campaign"))}
          onDone={() => void grant("campaign", step.campaign.id)}
          onClose={() => finish({ ok: false, cancelled: true })}
          topInset={insets.top}
          bottomInset={insets.bottom}
        />
      ) : (
        <View style={[styles.fill, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
          {error ? (
            <>
              <AppText style={{ color: theme.colors.onMedia, textAlign: "center" }}>
                {error}
              </AppText>
              <View style={{ height: 16 }} />
              <Button label="Close" onPress={() => finish({ ok: false, message: error })} />
            </>
          ) : (
            <ActivityIndicator color={theme.colors.onMedia} />
          )}
        </View>
      )}
    </View>
  );
}

type Campaign = Extract<RewardStep, { kind: "campaign" }>["campaign"];

function CampaignAd({
  campaign,
  onFailed,
  onDone,
  onClose,
  topInset,
  bottomInset,
}: {
  campaign: Campaign;
  onFailed(): void;
  onDone(): void;
  onClose(): void;
  topInset: number;
  bottomInset: number;
}) {
  const { theme } = useTheme();
  const player = useVideoPlayer({ uri: campaign.videoUrl, useCaching: false }, (p) => {
    p.loop = true;
    p.muted = false;
    p.play();
  });
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [granting, setGranting] = useState(false);
  const counted = useRef(false);

  // the countdown starts when the video actually plays; an error moves on to the next kind of ad
  useEventListener(player, "statusChange", ({ status }) => {
    if (status === "readyToPlay" && !counted.current) {
      counted.current = true;
      trackAd(campaign.id, campaign.creativeId, "impression", AD_PAGE);
      setStartedAt(Date.now());
    }
    if (status === "error") onFailed();
  });
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const left = startedAt === null ? campaign.seconds : secondsLeft(startedAt, campaign.seconds, Math.max(now, startedAt));
  const done = startedAt !== null && left === 0;

  return (
    <View style={styles.fill}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />
      <View style={[styles.top, { top: topInset + 8 }]}>
        <View style={[styles.pill, { backgroundColor: theme.colors.mediaScrim }]}>
          <AppText variant="caption" style={{ color: theme.colors.onMedia }} numberOfLines={1}>
            Sponsored · {campaign.advertiser}
          </AppText>
        </View>
        {done ? null : (
          <View style={[styles.pill, { backgroundColor: theme.colors.mediaScrim }]} accessibilityLiveRegion="polite">
            <AppText variant="caption" style={{ color: theme.colors.onMedia }}>
              {startedAt === null ? "Loading…" : `Reward in ${left}s`}
            </AppText>
          </View>
        )}
        <GlassButton icon="close" accessibilityLabel={done ? "Close the ad" : "Close the ad and cancel the save"} dark onPress={onClose} />
      </View>
      <View style={[styles.bottom, { paddingBottom: bottomInset + 16 }]}>
        {campaign.headline ? (
          <AppText variant="heading" style={{ color: theme.colors.onMedia }} numberOfLines={2}>
            {campaign.headline}
          </AppText>
        ) : null}
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Button
            label="Learn more"
            variant="outline"
            flex
            onPress={() => {
              trackAd(campaign.id, campaign.creativeId, "click", AD_PAGE);
              void openExternal(campaign.destinationUrl);
            }}
          />
          <Button
            label={done ? "Continue to save" : `Save in ${left}s`}
            flex
            disabled={!done || granting}
            loading={granting}
            onPress={() => {
              setGranting(true);
              player.pause();
              onDone();
            }}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "flex-end" },
  pill: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, flexShrink: 1, marginRight: "auto" },
  bottom: { position: "absolute", left: 16, right: 16, bottom: 0, gap: 12 },
});
