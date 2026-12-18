/**
 * A bottom sheet: a dimmed backdrop (tap to close) and a rounded card that slides up from the
 * bottom edge, above the home indicator, and rises with the keyboard. Every chat menu and picker
 * uses this one component so they all look, move and close the same way.
 */
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export function Sheet({
  visible,
  onClose,
  title,
  children,
  tall,
}: {
  visible: boolean;
  onClose(): void;
  title?: string;
  children: ReactNode;
  /** Take most of the screen (pickers, search). */
  tall?: boolean;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: theme.colors.mediaScrimSoft }} />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: theme.colors.background,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: theme.spacing.sm,
            paddingBottom: Math.max(insets.bottom, theme.spacing.md),
            maxHeight: tall ? "88%" : "75%",
            minHeight: tall ? "70%" : undefined,
            ...theme.shadows.floating,
          }}
        >
          <View style={{ alignSelf: "center", width: 38, height: 5, borderRadius: 3, backgroundColor: theme.colors.border, marginBottom: theme.spacing.sm }} />
          {title ? (
            <AppText variant="heading" accessibilityRole="header" style={{ textAlign: "center", marginBottom: theme.spacing.sm }}>
              {title}
            </AppText>
          ) : null}
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One tappable row in a sheet: an icon, a label, and red when it destroys something. */
export function SheetRow({ icon, label, onPress, danger, right }: { icon: ReactNode; label: string; onPress(): void; danger?: boolean; right?: ReactNode }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, minHeight: 50, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
    >
      {icon}
      <AppText variant="body" tone={danger ? "danger" : "primary"} style={{ flex: 1 }}>
        {label}
      </AppText>
      {right}
    </Pressable>
  );
}
