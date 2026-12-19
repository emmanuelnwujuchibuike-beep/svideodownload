/**
 * A bottom sheet: a dimmed backdrop (tap to close) and a rounded card that slides up from the
 * bottom edge, above the home indicator, and rises with the keyboard. Every chat menu and picker
 * uses this one component so they all look, move and close the same way.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, LayoutAnimation, Modal, Platform, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { sheetLayout } from "@/components/sheet-layout";
import { AppText } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export function Sheet({
  visible,
  onClose,
  title,
  children,
  tall,
  solid,
}: {
  visible: boolean;
  onClose(): void;
  title?: string;
  children: ReactNode;
  /** Take most of the screen (pickers, search). */
  tall?: boolean;
  /** A plain opaque card (white / black) with a hairline edge: never reads as glass over a video (Reels comments). */
  solid?: boolean;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboardHeight(visible);
  const layout = sheetLayout({ tall: !!tall, keyboard, windowHeight, topInset: insets.top, bottomInset: insets.bottom, ios: Platform.OS === "ios", gap: theme.spacing.md });
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: theme.colors.mediaScrimSoft }} />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: solid ? theme.colors.surface : theme.colors.background,
            borderTopWidth: solid ? 1 : 0,
            borderColor: theme.colors.border,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: theme.spacing.sm,
            paddingBottom: layout.paddingBottom,
            maxHeight: layout.maxHeight as number,
            minHeight: layout.minHeight as number | undefined,
            height: layout.height as number | undefined,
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
          {/* the keyboard sits here (iOS): the sheet's own colour runs behind it, never the page under the sheet */}
          {layout.spacer ? <View style={{ height: layout.spacer }} /> : null}
        </View>
      </View>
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

/** The keyboard's height while the sheet is open (0 when it's down), moving with the keyboard's own animation on iOS. */
export function useKeyboardHeight(active: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!active) return;
    const ios = Platform.OS === "ios";
    const animate = (duration?: number) => {
      if (ios) LayoutAnimation.configureNext({ duration: duration || 250, update: { type: LayoutAnimation.Types.keyboard } });
    };
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) => {
      animate(e.duration);
      setHeight(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", (e) => {
      animate(e.duration);
      setHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
      setHeight(0);
    };
  }, [active]);
  return height;
}
