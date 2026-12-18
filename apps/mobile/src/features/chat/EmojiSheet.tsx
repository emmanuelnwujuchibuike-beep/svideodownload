/** The composer's emoji sheet: tap an emoji to add it where you're typing; the sheet stays open for more. */
import { Pressable, ScrollView, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { EMOJI_GROUPS } from "./emoji";

export function EmojiSheet({ visible, onClose, onPick }: { visible: boolean; onClose(): void; onPick(emoji: string): void }) {
  const { theme } = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="Emoji">
      <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg }}>
        {EMOJI_GROUPS.map((g) => (
          <View key={g.label} style={{ marginBottom: theme.spacing.sm }}>
            <AppText variant="caption" tone="secondary" style={{ marginBottom: 4 }}>
              {g.label}
            </AppText>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {g.emoji.map((e) => (
                <Pressable key={e} accessibilityRole="button" accessibilityLabel={`Add ${e}`} onPress={() => onPick(e)} style={({ pressed }) => ({ width: "12.5%", aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}>
                  <AppText style={{ fontSize: 26, lineHeight: 32 }}>{e}</AppText>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}
