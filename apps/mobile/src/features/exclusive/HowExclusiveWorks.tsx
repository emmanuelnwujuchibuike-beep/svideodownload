/**
 * "How Exclusive works" (owner, 2026-12-19: make it known how Exclusive works and how content is distributed). For
 * members and for creators. On iPhone it says nothing about buying (profile-exclusive.ts howExclusiveWorks).
 */
import { Platform, ScrollView, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { howExclusiveWorks, type HowItem } from "./profile-exclusive";

function Item({ it }: { it: HowItem }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: theme.spacing.md, alignItems: "flex-start" }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name={it.icon} size={18} color={theme.colors.accentInk} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyStrong">{it.title}</AppText>
        <AppText variant="callout" tone="secondary">
          {it.body}
        </AppText>
      </View>
    </View>
  );
}

export function HowExclusiveWorks({ visible, onClose, fees }: { visible: boolean; onClose(): void; fees?: { purchaseFeePercent?: number; withdrawalFeePercent?: number } }) {
  const { theme } = useTheme();
  const how = howExclusiveWorks(Platform.OS, fees);
  return (
    <Sheet visible={visible} onClose={onClose} title="How Exclusive works" tall>
      <ScrollView contentContainerStyle={{ gap: theme.spacing.lg, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xxl }}>
        <AppText variant="label" tone="secondary">
          FOR MEMBERS
        </AppText>
        {how.members.map((it) => (
          <Item key={it.title} it={it} />
        ))}
        <AppText variant="label" tone="secondary" style={{ marginTop: theme.spacing.md }}>
          FOR CREATORS
        </AppText>
        {how.creators.map((it) => (
          <Item key={it.title} it={it} />
        ))}
      </ScrollView>
    </Sheet>
  );
}
