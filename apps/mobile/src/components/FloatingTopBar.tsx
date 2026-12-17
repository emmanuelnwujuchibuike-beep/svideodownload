import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/theme/ThemeProvider";

/**
 * Glass buttons that stay put at the top while the page scrolls under them (owner, 2026-12-17: Home's Search
 * and Add friends, and Profile's, float on scroll). Sits over the screen; only the buttons take touches.
 * The page keeps a 44-pt spacer where the buttons sit at rest (FLOATING_BAR_HEIGHT).
 */
export const FLOATING_BAR_HEIGHT = 44;

export function FloatingTopBar({
  left,
  right,
}: {
  left?: ReactNode;
  right?: ReactNode;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        top: insets.top + theme.spacing.sm,
        left: theme.spacing.lg,
        right: theme.spacing.lg,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <View
        pointerEvents="box-none"
        style={{ flexDirection: "row", gap: theme.spacing.sm }}
      >
        {left}
      </View>
      <View
        pointerEvents="box-none"
        style={{ flexDirection: "row", gap: theme.spacing.sm }}
      >
        {right}
      </View>
    </View>
  );
}
