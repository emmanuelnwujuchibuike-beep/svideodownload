/**
 * A post's poll above its comments (the website's features/social/post-poll.tsx PostPoll): the question, each option
 * with its share, a few public voters' faces, and your vote. You choose whether your vote is public (your face on
 * the option) or private (counted only). The owner can replace or remove it. Fails open: no poll, nothing drawn.
 */
import type { PostPoll } from "@frenzsave/sdk";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { AppText, Avatar, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { pollPercents, withPostVote } from "./post-poll";

export function PostPollCard({ poll: start, signedIn, onNeedSignIn, onEdit, onRemoved }: { poll: PostPoll; signedIn: boolean; onNeedSignIn(): void; onEdit(): void; onRemoved(): void }) {
  const { theme } = useTheme();
  const [poll, setPoll] = useState(start);
  const [shown, setShown] = useState(start.viewerVote?.isPublic ?? false);
  const shares = pollPercents(poll);
  const vote = async (optionId: string, isPublic = shown) => {
    if (!signedIn) return onNeedSignIn();
    if (poll.closed) return;
    const before = poll;
    setPoll(withPostVote(poll, optionId, isPublic));
    try {
      await getApi().votePostPoll(poll.postId, optionId, isPublic);
    } catch (e) {
      setPoll(before);
      Alert.alert("Vote not saved", e instanceof Error && e.message ? e.message : "Check your connection and try again.");
    }
  };
  const togglePublic = () => {
    const next = !shown;
    setShown(next);
    // already voted: the same vote again, now public or private
    if (poll.viewerVote) void vote(poll.viewerVote.optionId, next);
  };
  const manage = () =>
    Alert.alert("Your poll", undefined, [
      { text: "Replace it", onPress: onEdit },
      {
        text: "Remove it",
        style: "destructive",
        onPress: () =>
          void getApi()
            .removePostPoll(poll.postId)
            .then(onRemoved, () => Alert.alert("Not removed", "Check your connection and try again.")),
      },
      { text: "Cancel", style: "cancel" },
    ]);

  return (
    <View style={{ gap: 10, padding: theme.spacing.md, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="stats-chart" size={16} color={theme.colors.accentInk} />
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {poll.question || "Vote"}
        </AppText>
        {poll.isOwner ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Manage your poll" hitSlop={8} onPress={manage}>
            <Icon name="ellipsis-horizontal" size={18} color={theme.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {poll.options.map((o, i) => {
        const chosen = poll.viewerVote?.optionId === o.id;
        return (
          <Pressable key={o.id} accessibilityRole="button" accessibilityLabel={`${o.label}, ${shares[i]} percent${chosen ? ", your vote" : ""}`} accessibilityState={{ selected: chosen, disabled: poll.closed }} onPress={() => void vote(o.id)}>
            <View style={{ borderRadius: 12, overflow: "hidden", borderWidth: 1, borderColor: chosen ? theme.colors.accent : theme.colors.border }}>
              <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${shares[i] ?? 0}%`, backgroundColor: theme.colors.accentSoft }} />
              <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>
                {chosen ? <Icon name="checkmark-circle" size={17} color={theme.colors.accentInk} /> : null}
                <AppText variant="callout" style={{ flex: 1 }}>
                  {o.label}
                </AppText>
                <View style={{ flexDirection: "row" }}>
                  {o.publicVoters.slice(0, 3).map((v, j) => (
                    <View key={v.handle} style={{ marginLeft: j ? -8 : 0 }}>
                      <Avatar uri={v.avatarUrl} handle={v.handle} size={20} ring={false} label={`${v.displayName}'s photo`} />
                    </View>
                  ))}
                </View>
                <AppText variant="caption" tone="secondary">
                  {shares[i]}%
                </AppText>
              </View>
            </View>
          </Pressable>
        );
      })}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <AppText variant="caption" tone="secondary" style={{ flex: 1 }}>
          {poll.totalVotes === 1 ? "1 vote" : `${poll.totalVotes} votes`}
          {poll.closed ? " · Closed" : poll.viewerVote ? " · Tap another to change" : " · Tap to vote"}
        </AppText>
        {signedIn && !poll.closed ? (
          <Pressable accessibilityRole="switch" accessibilityLabel="Show my vote" accessibilityState={{ checked: shown }} onPress={togglePublic} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon name={shown ? "eye" : "eye-off-outline"} size={15} color={shown ? theme.colors.accentInk : theme.colors.textSecondary} />
            <AppText variant="caption" style={{ color: shown ? theme.colors.accentInk : theme.colors.textSecondary }}>
              {shown ? "Public vote" : "Private vote"}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
