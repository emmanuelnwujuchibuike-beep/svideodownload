import { Image, Pressable, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import type { SaveFormat } from "./save-plan";

/** The items of a link with several posts, three to a row; each one ticked until tapped off. */
export function ItemGrid({ items, unpicked, disabled, onToggle }: { items: SaveFormat[]; unpicked: ReadonlySet<string>; disabled: boolean; onToggle(id: string): void }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: theme.spacing.md }}>
      {items.map((f, i) => {
        const on = !unpicked.has(f.formatId);
        return (
          <Pressable
            key={f.formatId}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={`Item ${i + 1}, ${f.kind === "image" ? "photo" : f.kind}`}
            disabled={disabled}
            onPress={() => onToggle(f.formatId)}
            style={{ width: "32%", aspectRatio: 3 / 4, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center", opacity: on ? 1 : 0.45 }}
          >
            {f.thumbnail ? (
              <Image source={{ uri: f.thumbnail }} style={{ position: "absolute", width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <View style={{ alignItems: "center", gap: 4 }}>
                <Icon name={f.kind === "image" ? "image-outline" : "film-outline"} size={22} color={theme.colors.textSecondary} />
                <AppText variant="caption" tone="secondary">{String(i + 1)}</AppText>
              </View>
            )}
            <View style={{ position: "absolute", top: 6, right: 6 }}>
              <Icon name={on ? "checkmark-circle" : "ellipse-outline"} size={22} color={on ? theme.colors.accent : theme.colors.textSecondary} />
            </View>
            {f.kind === "video" ? (
              <View style={{ position: "absolute", bottom: 6, left: 6 }}>
                <Icon name="play" size={14} color={theme.colors.textSecondary} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
