/**
 * The Exclusive tab on someone's profile (website features/sub/sub-tab.tsx, visitor side): what it is, then the
 * action this viewer may take, then the creator's gallery.
 *
 *  · Android: the price (with the fee spelled out) and Subscribe, paid from the wallet (SubscribeSheet).
 *  · iPhone: no price and no Subscribe, ever (App Review 3.1.1 / 3.1.3; profile-exclusive.ts) — the server doesn't
 *    even send a price there. Subscribers see their posts on every device.
 *  · Price "as inquiry": Inquire on both — it opens the chat with the creator's auto message and moves no money.
 */
import type { AppExclusive, SubGalleryPage } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, View } from "react-native";

import { AppText, Button, Card, EmptyState, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { reportExclusivePost } from "./report-exclusive";
import { ExclusiveGallery } from "./ExclusiveGallery";
import { HowExclusiveWorks } from "./HowExclusiveWorks";
import { offerAction, priceSummary, subscribedLine } from "./profile-exclusive";
import { SubscribeSheet } from "./SubscribeSheet";

export interface ExclusiveCreatorRef {
  id: string;
  displayName: string;
  handle: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

/** "12 photos · 3 videos — " from the server's real counts; nothing when there are none or they weren't sent. */
function mediaCount(t: { images: number; videos: number } | undefined): string {
  if (!t || t.images + t.videos === 0) return "";
  const parts = [t.images ? `${t.images.toLocaleString("en-US")} photo${t.images === 1 ? "" : "s"}` : "", t.videos ? `${t.videos.toLocaleString("en-US")} video${t.videos === 1 ? "" : "s"}` : ""].filter(Boolean);
  return `${parts.join(" · ")} — `;
}

export function ExclusiveTab({ creator, ex, signedIn }: { creator: ExclusiveCreatorRef; ex: AppExclusive; signedIn: boolean }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [page, setPage] = useState<SubGalleryPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [subscribing, setSubscribing] = useState(false);
  const [how, setHow] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .subGallery(creator.id, null, ctl.signal)
      .then(
        (p) => !ctl.signal.aborted && (setPage(p), setError(null)),
        (e: unknown) => !ctl.signal.aborted && setError(e instanceof Error && e.message ? e.message : "Exclusive posts couldn't load."),
      );
    return () => ctl.abort();
  }, [creator.id, nonce]);

  const action = offerAction(ex, page?.membership, Platform.OS);
  const price = priceSummary(ex, Platform.OS);
  const needSignIn = () => router.push("/sign-in");

  const inquire = () => {
    if (!signedIn) return needSignIn();
    if (asking) return;
    setAsking(true);
    getApi()
      .inquire(creator.id)
      .then(
        ({ conversationId }) => {
          setAsking(false);
          router.push({ pathname: "/chat/[id]", params: { id: conversationId, title: creator.displayName, avatar: creator.avatarUrl ?? "", verified: creator.isVerified ? "1" : "", handle: creator.handle, other: creator.id } });
        },
        (e: unknown) => {
          setAsking(false);
          Alert.alert("Couldn't inquire", e instanceof Error && e.message ? e.message : "Try again.");
        },
      );
  };

  const onLocked = () => {
    if (action === "subscribe") return signedIn ? setSubscribing(true) : needSignIn();
    if (action === "inquire") return inquire();
    Alert.alert("Subscribers only", `This post is for ${creator.displayName}'s subscribers.`);
  };

  const line = subscribedLine(page?.membership) ?? (action === "inquire" ? "Price on inquiry" : price);

  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ paddingHorizontal: theme.spacing.lg }}>
        <Card>
          <View style={{ gap: theme.spacing.sm }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
              <Icon name="lock-closed" size={18} color={theme.colors.accentInk} />
              <AppText variant="heading" style={{ flex: 1 }}>
                {creator.displayName}&apos;s Exclusive
              </AppText>
              <Pressable accessibilityRole="button" accessibilityLabel="How Exclusive works" onPress={() => setHow(true)} hitSlop={10}>
                <Icon name="information-circle-outline" size={22} color={theme.colors.textSecondary} />
              </Pressable>
            </View>
            <AppText tone="secondary">
              {mediaCount(page?.totals)}specially made photos and videos for subscribers.
            </AppText>
            {line ? <AppText variant="bodyStrong">{line}</AppText> : null}
            {action === "subscribe" ? <Button label="Subscribe" icon="lock-open-outline" onPress={() => (signedIn ? setSubscribing(true) : needSignIn())} /> : null}
            {action === "inquire" ? <Button label={asking ? "Opening chat…" : "Inquire"} icon="chatbubble-ellipses-outline" onPress={inquire} disabled={asking} /> : null}
            <Pressable accessibilityRole="button" onPress={() => setHow(true)}>
              <AppText variant="caption" tone="accent">
                How Exclusive works
              </AppText>
            </Pressable>
          </View>
        </Card>
      </View>

      {error ? (
        <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm }}>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load" body={error} tag={null} />
          <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
        </View>
      ) : !page ? (
        <ActivityIndicator color={theme.colors.textSecondary} style={{ marginTop: theme.spacing.lg }} />
      ) : page.posts.length ? (
        <ExclusiveGallery posts={page.posts} access={page.access} onLocked={onLocked} onReport={page.isCreator ? undefined : reportExclusivePost} />
      ) : (
        <EmptyState icon="lock-closed-outline" title="No exclusive posts yet" body={`When ${creator.displayName} posts exclusive content, it shows up here.`} tag={null} />
      )}

      {action === "subscribe" ? (
        <SubscribeSheet
          visible={subscribing}
          creatorId={creator.id}
          creatorName={creator.displayName}
          ex={ex}
          onClose={() => setSubscribing(false)}
          onSubscribed={() => setNonce((n) => n + 1)}
        />
      ) : null}
      <HowExclusiveWorks visible={how} onClose={() => setHow(false)} fees={ex.quote ? { purchaseFeePercent: ex.quote.feePercent } : undefined} />
    </View>
  );
}
