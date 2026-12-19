/**
 * A post's ⋯ menu, after the website's feed card (features/feed/feed-post-card.tsx): Share, Copy link, Download, then
 * for someone else's post Follow / Unfollow, Mute creator, Hide this post, Not interested and Report (with its
 * reasons, in the same sheet); on your own post, Promote and Mark as mature. A sheet, not an alert: Android alerts hold only three buttons.
 */
import type { FeedItem } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Share, View } from "react-native";

import { Sheet, SheetRow } from "@/components/Sheet";
import { Icon } from "@/components/ui";
import { REPORT_REASONS } from "@/features/chat/options-spec";
import { getApi } from "@/lib/api";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

import { downloadPost } from "./download-post";

export const postLink = (id: string) => `${env.apiBaseUrl}/p/${id}`;

export interface PostMenuActions {
  follow(item: FeedItem): Promise<boolean>;
  mute(item: FeedItem): Promise<boolean>;
  hide(item: FeedItem): void;
  /** Change the card on screen (useFeed's patch) — after the Mature label changes. */
  patch?(item: FeedItem): void;
}

export function PostMenu({ item, signedIn, actions, onClose, onNeedSignIn }: { item: FeedItem | null; signedIn: boolean; actions: PostMenuActions; onClose(): void; onNeedSignIn(): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [reporting, setReporting] = useState(false);
  const icon = (name: React.ComponentProps<typeof Icon>["name"], danger = false) => <Icon name={name} size={21} color={danger ? theme.colors.danger : theme.colors.text} />;
  const close = () => {
    setReporting(false);
    onClose();
  };
  const signedInOnly = (run: () => void) => () => {
    if (!signedIn) {
      close();
      return onNeedSignIn();
    }
    run();
  };
  if (!item) return null;
  const name = item.publisher.displayName || `@${item.publisher.handle}`;

  const rows = reporting ? (
    REPORT_REASONS.map((reason) => (
      <SheetRow
        key={reason}
        icon={icon("flag-outline", true)}
        label={reason}
        onPress={() => {
          close();
          void getApi()
            .report("post", item.id, reason)
            .then(
              () => Alert.alert("Reported", "Thanks — our team will review it."),
              () => Alert.alert("Not sent", "Your report didn't go through. Try again."),
            );
        }}
      />
    ))
  ) : (
    <>
      <SheetRow
        icon={icon("share-outline")}
        label="Share"
        onPress={() => {
          close();
          void Share.share({ message: postLink(item.id) }).catch(() => undefined);
        }}
      />
      <SheetRow
        icon={icon("link-outline")}
        label="Copy link"
        onPress={() => {
          close();
          void Clipboard.setStringAsync(postLink(item.id)).then(() => Alert.alert("Link copied"));
        }}
      />
      {item.mediaKind === "video" || item.mediaKind === "image" ? (
        <SheetRow
          icon={icon("download-outline")}
          label="Download"
          onPress={signedInOnly(() => {
            close();
            void downloadPost(item.id).then((r) =>
              r.ok
                ? Alert.alert("Saved to your Photos", r.remaining !== null ? `${r.remaining} free download${r.remaining === 1 ? "" : "s"} left today.` : undefined)
                : Alert.alert(r.upgrade ? "Frenz Pro" : "Not downloaded", r.message),
            );
          })}
        />
      ) : null}
      {item.isOwner && !item.mature && (item.mediaKind === "video" || item.mediaKind === "image") ? (
        // 0363: the post becomes the ad, everywhere it fits (the server says if it can't, e.g. a video saved from elsewhere)
        <SheetRow
          icon={icon("megaphone-outline")}
          label="Promote"
          onPress={() => {
            close();
            router.push({ pathname: "/promote", params: { post: item.id } });
          }}
        />
      ) : null}
      {item.isOwner ? (
        // the creator's own Mature tick (PATCH /api/posts/[id]); a post our team marked is locked (409, said as is)
        <SheetRow
          icon={icon(item.mature ? "eye-outline" : "eye-off-outline")}
          label={item.mature ? "Remove 18+ label" : "Mark as 18+"}
          onPress={() => {
            close();
            const on = !item.mature;
            void getApi()
              .setPostMature(item.id, on)
              .then(
                () => {
                  const { mature: _was, ...rest } = item;
                  actions.patch?.(on ? { ...item, mature: true } : rest);
                  Alert.alert(on ? "Marked as 18+" : "18+ label removed", on ? "It's covered for people who haven't turned 18+ posts on, and can't go to stories." : "Everyone can see it again.");
                },
                (e: unknown) => Alert.alert("Not changed", e instanceof Error && e.message ? e.message : "Try again."),
              );
          }}
        />
      ) : (
        <>
          <SheetRow
            icon={icon(item.isFollowing ? "person-remove-outline" : "person-add-outline")}
            label={item.isFollowing ? `Unfollow ${name}` : `Follow ${name}`}
            onPress={signedInOnly(() => {
              close();
              void actions.follow(item).then((ok) => !ok && Alert.alert("Didn't go through", "Try again."));
            })}
          />
          <SheetRow
            icon={icon("notifications-off-outline")}
            label={`Mute ${name}`}
            onPress={signedInOnly(() => {
              close();
              void actions.mute(item).then((ok) => (ok ? Alert.alert("Muted", `You won't see ${name}'s posts in your feed. They aren't told.`) : Alert.alert("Not muted", "Try again.")));
            })}
          />
          <SheetRow
            icon={icon("eye-off-outline")}
            label="Hide this post"
            onPress={() => {
              close();
              actions.hide(item);
            }}
          />
          <SheetRow
            icon={icon("remove-circle-outline")}
            label="Not interested"
            onPress={() => {
              close();
              actions.hide(item);
            }}
          />
          <SheetRow icon={icon("flag-outline", true)} label="Report" danger onPress={signedInOnly(() => setReporting(true))} />
        </>
      )}
    </>
  );

  return (
    <Sheet visible={!!item} onClose={close} title={reporting ? "Why are you reporting this post?" : undefined}>
      <View style={{ paddingBottom: theme.spacing.sm }}>{rows}</View>
    </Sheet>
  );
}
