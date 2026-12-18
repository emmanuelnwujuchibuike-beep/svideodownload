/**
 * View a profile photo or cover full screen (owner 2026-12-18: tapping a cover or profile picture offers View and,
 * on your own profile, Edit). Tap anywhere or the glass close button to leave.
 */
import { Image, Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassButton } from "@/components/Glass";
import { useTheme } from "@/theme/ThemeProvider";

export function PhotoViewer({ uri, label, round, onClose }: { uri: string | null; label: string; round?: boolean; onClose(): void }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!uri} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center" }}>
        {uri ? (
          round ? (
            <Image source={{ uri }} accessibilityLabel={label} style={{ width: "86%", aspectRatio: 1, borderRadius: 9999 }} resizeMode="cover" />
          ) : (
            <Image source={{ uri }} accessibilityLabel={label} style={StyleSheet.absoluteFill} resizeMode="contain" />
          )
        ) : null}
      </Pressable>
      <View style={{ position: "absolute", top: insets.top + theme.spacing.sm, right: theme.spacing.lg }}>
        <GlassButton icon="close" dark accessibilityLabel="Close" onPress={onClose} />
      </View>
    </Modal>
  );
}
