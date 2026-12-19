/**
 * The story rings across the top of the feed, like the website's (features/stories). Your own ring comes first: with
 * a story up it is ringed in violet and tapping it plays your story; without one it is your face with a + and
 * tapping it opens Create. Posting a story is always from Create (owner 2026-12-18: "users then use the create button
 * to post after they have posted on story, cause tapping on it now opens the story").
 */
import type { StoryRing } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { Image, Pressable, ScrollView, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { orderRings, ringSeen } from "./story-rules";
import { openStories } from "./viewer-queue";

const SIZE = 66;

function Ring({ ring, label, uri, seen, badge, onPress }: { ring: boolean; label: string; uri: string | null; seen: boolean; badge?: boolean; onPress(): void }) {
  const { theme } = useTheme();
  const inner = SIZE - 8;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ alignItems: "center", gap: 6, width: 72 }}>
      <View
        style={{
          width: SIZE,
          height: SIZE,
          borderRadius: SIZE / 2,
          borderWidth: ring ? 2.5 : 0,
          borderColor: seen ? theme.colors.border : theme.colors.accent,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {uri ? (
          <Image source={{ uri }} style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: theme.colors.fill }} />
        ) : (
          <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name="person" size={26} color={theme.colors.accentInk} />
          </View>
        )}
        {badge ? (
          <View style={{ position: "absolute", right: 0, bottom: 0, width: 22, height: 22, borderRadius: 11, backgroundColor: theme.colors.accentInk, borderWidth: 2, borderColor: theme.colors.background, alignItems: "center", justifyContent: "center" }}>
            <Icon name="add" size={14} color={theme.colors.onGradient} />
          </View>
        ) : null}
      </View>
      <AppText variant="caption" numberOfLines={1} style={{ maxWidth: 72 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function StoriesRail({ rings, myId, signedIn, inset = 0 }: { rings: StoryRing[]; myId: string | null; signedIn: boolean; /** Side padding when the rail runs edge to edge (Messages). */ inset?: number }) {
  const router = useRouter();
  const { theme } = useTheme();
  const { mine, others } = orderRings(rings, myId);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm, paddingHorizontal: inset }}>
      {mine ? (
        <Ring ring label="Your story" uri={mine.avatarUrl} seen={ringSeen(mine)} onPress={() => openStories(router, rings, myId, mine.userId)} />
      ) : (
        <Ring ring={false} badge label={signedIn ? "Your story" : "Add story"} uri={null} seen={false} onPress={() => router.push(signedIn ? "/create" : "/sign-in")} />
      )}
      {others.map((r) => (
        <Ring key={r.userId} ring label={r.displayName || r.handle} uri={r.avatarUrl} seen={ringSeen(r)} onPress={() => openStories(router, rings, myId, r.userId)} />
      ))}
    </ScrollView>
  );
}
