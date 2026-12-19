/**
 * The reputation rank pill — the website's (app/u/[handle]: a small gradient pill on the handle line). The rank and its
 * two colours come from the server (lib/social/reputation.ts), so no colour is written here. Tapping says what it is.
 */
import type { ProfileReputation } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter, type Href } from "expo-router";
import { Alert, Pressable } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { reputationLine } from "./visitor-profile";

export function ReputationPill({ reputation, own = false }: { reputation: ProfileReputation; own?: boolean }) {
  const { theme } = useTheme();
  const router = useRouter();
  const fg = theme.colors.onGradient;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reputation: ${reputation.rank.name}`}
      accessibilityHint={own ? "Shows all ranks and how to rank up" : undefined}
      // your own pill opens Reputation (every rank, how to rank up); someone else's says what it is
      onPress={() => (own ? router.push("/hub/reputation" as Href) : Alert.alert(`${reputation.rank.name} rank`, reputationLine(reputation, own)))}
      hitSlop={6}
    >
      <LinearGradient
        colors={[reputation.rank.from, reputation.rank.to]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flexDirection: "row", alignItems: "center", gap: 4, height: 24, paddingLeft: 7, paddingRight: 10, borderRadius: theme.radius.pill }}
      >
        <Icon name="trophy" size={12} color={fg} />
        <AppText variant="caption" style={{ color: fg, fontFamily: theme.typography.bodyStrong.fontFamily }}>
          {reputation.rank.name}
        </AppText>
      </LinearGradient>
    </Pressable>
  );
}
