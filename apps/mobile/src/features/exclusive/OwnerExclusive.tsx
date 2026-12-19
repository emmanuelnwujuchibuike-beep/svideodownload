/**
 * Your own Exclusive tab (website features/sub/sub-tab.tsx, owner side). Before you've gone live: the setup
 * (ExclusiveSetup). Once live: one card — your price (or Inquiry), live or paused, your real subscriber count and
 * balance (GET /api/sub/earnings, every number from the server), Dashboard, Share link and How it works — then your
 * own gallery, unlocked.
 *
 * Posting a new exclusive post is on frenzsave.com for now: the composer makes the blurred preview clip in the browser
 * (lib/media/make-blur-clip.ts), which the app can't yet. Planned for the app; never implied as done.
 */
import { profileShareUrl, type AppExclusive, type SubEarningsView, type SubGalleryPage } from "@frenzsave/sdk";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Share, View } from "react-native";

import { AppText, Button, Card, EmptyState, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

import { ExclusiveGallery } from "./ExclusiveGallery";
import { ExclusiveSetup } from "./ExclusiveSetup";
import { usdText } from "./exclusive-rules";
import { HowExclusiveWorks } from "./HowExclusiveWorks";

type Owner = NonNullable<AppExclusive["owner"]>;

export const exclusiveLink = (handle: string) => `${profileShareUrl(env.apiBaseUrl, handle)}?tab=sub`;

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
      <AppText variant="heading">{value}</AppText>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
    </View>
  );
}

export function OwnerExclusive({ userId, handle, owner: initial }: { userId: string; handle: string; owner: Owner }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [owner, setOwner] = useState(initial);
  const [page, setPage] = useState<SubGalleryPage | null>(null);
  const [earn, setEarn] = useState<SubEarningsView | null>(null);
  const [how, setHow] = useState(false);
  const live = owner.settings.setupCompleted;
  // read again each time the profile is back on screen (after posting, the new post is in the gallery)
  const focused = useIsFocused();

  useEffect(() => {
    if (!live || !focused) return;
    const ctl = new AbortController();
    const api = getApi();
    void api.subGallery(userId, null, ctl.signal).then((p) => !ctl.signal.aborted && setPage(p), () => undefined);
    void api.subEarnings(ctl.signal).then((e) => !ctl.signal.aborted && setEarn(e), () => undefined);
    return () => ctl.abort();
  }, [live, userId, focused]);

  if (!live) {
    return (
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}>
        <ExclusiveSetup owner={owner} os={Platform.OS} onLive={(settings) => setOwner({ ...owner, settings })} />
        <Button label="How Exclusive works" variant="outline" icon="information-circle-outline" onPress={() => setHow(true)} />
        <HowExclusiveWorks visible={how} onClose={() => setHow(false)} fees={owner.bounds} />
      </View>
    );
  }

  const s = owner.settings;
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ paddingHorizontal: theme.spacing.lg }}>
        <Card>
          <View style={{ gap: theme.spacing.md }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
              <Icon name="lock-closed" size={18} color={theme.colors.accentInk} />
              <AppText variant="heading" style={{ flex: 1 }}>
                Your Exclusive
              </AppText>
              <View style={{ borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: s.active ? theme.colors.accentSoft : theme.colors.fill }}>
                <AppText variant="caption" style={{ fontWeight: "700", color: s.active ? theme.colors.accentInk : theme.colors.textSecondary }}>
                  {s.active ? "LIVE" : "PAUSED"}
                </AppText>
              </View>
            </View>
            <AppText variant="bodyStrong">
              {s.priceCents ? `${usdText(s.priceCents)} / month` : "No price set"}
              {s.pricingMode === "inquiry" ? " · shown as Inquiry" : ""}
            </AppText>
            <View style={{ flexDirection: "row" }}>
              <Figure value={earn ? earn.earnings.activeSubscribers.toLocaleString("en-US") : "—"} label="Subscribers" />
              <Figure value={earn ? usdText(earn.earnings.availableCents) : "—"} label="Available" />
              <Figure value={earn ? usdText(earn.earnings.lifetimeCents) : "—"} label="Lifetime" />
            </View>
            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <Button label="Dashboard" icon="stats-chart-outline" flex onPress={() => router.push("/exclusive-dashboard")} />
              <Button label="Share link" variant="outline" icon="link-outline" flex onPress={() => void Share.share({ message: exclusiveLink(handle) }).catch(() => undefined)} />
            </View>
            <Button label="New exclusive post" icon="add" onPress={() => router.push("/exclusive-new")} />
            <Button label="How Exclusive works" variant="outline" icon="information-circle-outline" onPress={() => setHow(true)} />
          </View>
        </Card>
      </View>
      {!page ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : page.posts.length ? (
        <ExclusiveGallery posts={page.posts} access onLocked={() => undefined} />
      ) : (
        <EmptyState icon="lock-closed-outline" title="No exclusive posts yet" body="Your exclusive posts show here, blurred for everyone except your subscribers." tag={null} />
      )}
      <HowExclusiveWorks visible={how} onClose={() => setHow(false)} fees={owner.bounds} />
    </View>
  );
}
