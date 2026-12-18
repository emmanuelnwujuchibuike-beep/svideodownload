import { Pressable, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Icon, type IconName } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

/** What the chat's + offers, as on the website's attach sheet. */
export type AttachChoice = "library" | "camera" | "document" | "audio" | "location" | "contact" | "poll" | "gift";

const TILES: { id: AttachChoice; icon: IconName; label: string }[] = [
  { id: "library", icon: "images", label: "Gallery" },
  { id: "camera", icon: "camera", label: "Camera" },
  { id: "document", icon: "document-text", label: "Document" },
  { id: "audio", icon: "musical-notes", label: "Audio" },
  { id: "location", icon: "location", label: "Location" },
  { id: "contact", icon: "person-circle", label: "Contact" },
  { id: "poll", icon: "stats-chart", label: "Poll" },
  { id: "gift", icon: "gift", label: "Gift" },
];

/** The attach grid. `hide` drops tiles this chat can't use (no gift in a chat with nobody to gift). */
export function AttachSheet({ visible, hide = [], onClose, onPick }: { visible: boolean; hide?: AttachChoice[]; onClose(): void; onPick(c: AttachChoice): void }) {
  const { theme } = useTheme();
  const tiles = TILES.filter((t) => !hide.includes(t.id));
  return (
    <Sheet visible={visible} onClose={onClose} title="Send">
      <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.md }}>
        {tiles.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={t.label}
            onPress={() => onPick(t.id)}
            style={({ pressed }) => ({ width: "25%", alignItems: "center", gap: 6, paddingVertical: theme.spacing.md, opacity: pressed ? 0.6 : 1 })}
          >
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name={t.icon} size={26} color={theme.colors.accentInk} />
            </View>
            <AppText variant="caption">{t.label}</AppText>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}
