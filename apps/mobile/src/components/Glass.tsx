/**
 * Apple's Liquid Glass for the app's own floating controls (the system tab bar and
 * the navigation bar get it from iOS itself).
 *
 * Real glass only where iOS draws it: iOS 26+, the API present (some iOS 26 betas
 * lack it and crash), and Reduce Transparency off. Everywhere else — older iOS,
 * Android, web, or Reduce Transparency on — the same shape is drawn as a solid
 * fill with a hairline, so layouts never change between the two.
 */
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { useEffect, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { useTheme } from "@/theme/ThemeProvider";

import { AppText, Icon, type IconName } from "./ui";

/** True when this device can draw Liquid Glass at all (ignores the user's transparency setting). */
export function canDrawLiquidGlass(): boolean {
  if (Platform.OS !== "ios") return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

/** Liquid Glass available AND the person hasn't asked iOS to reduce transparency. */
export function useLiquidGlass(): boolean {
  const capable = canDrawLiquidGlass();
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (!capable) return;
    let alive = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(
      (v) => alive && setReduce(v),
    );
    const sub = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReduce,
    );
    return () => {
      alive = false;
      sub.remove();
    };
  }, [capable]);
  return capable && !reduce;
}

export function GlassSurface({
  children,
  style,
  interactive = false,
  pointerEvents,
  dark = false,
}: {
  children?: ReactNode;
  /** Always dark glass — for controls that sit over video, where light glass would wash out. */
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Glass that reacts to touch (buttons). */
  interactive?: boolean;
  pointerEvents?: "box-none" | "none" | "box-only" | "auto";
}) {
  const { theme } = useTheme();
  const glass = useLiquidGlass();
  if (glass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        isInteractive={interactive}
        colorScheme={dark ? "dark" : theme.scheme}
        style={style}
        pointerEvents={pointerEvents}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <View
      pointerEvents={pointerEvents}
      style={[
        dark
          ? {
              backgroundColor: theme.colors.mediaGlass,
              borderWidth: 1,
              borderColor: theme.colors.mediaGlassBorder,
            }
          : [
              {
                backgroundColor: theme.colors.surface,
                borderWidth: 1,
                borderColor: theme.colors.border,
              },
              theme.shadows.card,
            ],
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A round or pill glass button. With a label it is a capsule; without, a circle of `size`. */
export function GlassButton({
  icon,
  label,
  onPress,
  accessibilityLabel,
  size = 44,
  dark = false,
}: {
  icon: IconName;
  dark?: boolean;
  label?: string;
  onPress(): void;
  accessibilityLabel?: string;
  size?: number;
}) {
  const { theme } = useTheme();
  const shape: ViewStyle = label
    ? {
        minHeight: size,
        paddingHorizontal: theme.spacing.lg,
        borderRadius: theme.radius.pill,
        flexDirection: "row",
        gap: theme.spacing.sm,
      }
    : { width: size, height: size, borderRadius: size / 2 };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={label ? undefined : 6}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        transform: [{ scale: pressed ? 0.96 : 1 }],
      })}
    >
      <GlassSurface
        interactive
        dark={dark}
        style={[shape, { alignItems: "center", justifyContent: "center" }]}
      >
        <Icon
          name={icon}
          size={label ? 18 : Math.round(size * 0.46)}
          color={dark ? theme.colors.onMedia : undefined}
        />
        {label ? (
          <AppText
            variant="bodyStrong"
            style={dark ? { color: theme.colors.onMedia } : undefined}
          >
            {label}
          </AppText>
        ) : null}
      </GlassSurface>
    </Pressable>
  );
}

/** iOS 26+ wraps every navigation-bar button in its own Liquid Glass bubble (UIBarButtonItem). */
export function nativeBarDrawsGlass(os: string = Platform.OS, version: string | number = Platform.Version): boolean {
  return os === "ios" && parseInt(String(version), 10) >= 26;
}

/**
 * A button for a native header (headerRight / headerLeft). On iOS 26+ the navigation bar already draws the glass
 * bubble around it, so only the icon is drawn here — a GlassButton inside it would show two rings stacked. Elsewhere
 * the bar draws nothing, so it is the usual GlassButton.
 */
export function HeaderGlassButton({ icon, onPress, accessibilityLabel }: { icon: IconName; onPress(): void; accessibilityLabel: string }) {
  if (!nativeBarDrawsGlass()) return <GlassButton icon={icon} accessibilityLabel={accessibilityLabel} size={38} onPress={onPress} />;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} hitSlop={8} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={20} />
    </Pressable>
  );
}
