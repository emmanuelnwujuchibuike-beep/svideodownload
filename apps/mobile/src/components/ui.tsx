/**
 * The app's small set of building blocks. Every colour, size and radius comes
 * from the theme (theme/theme.ts) — no hex values in screens.
 */
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { useTheme } from "@/theme/ThemeProvider";
import type { TypeVariant } from "@/theme/theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color?: ComponentProps<typeof Ionicons>["color"] }) {
  const { theme } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? theme.colors.text} />;
}

export function AppText({
  variant = "body",
  tone = "primary",
  style,
  ...rest
}: TextProps & { variant?: TypeVariant; tone?: "primary" | "secondary" | "brand" | "danger" | "inverse" }) {
  const { theme } = useTheme();
  const color = {
    primary: theme.colors.text,
    secondary: theme.colors.textSecondary,
    brand: theme.colors.brand,
    danger: theme.colors.danger,
    inverse: theme.colors.brandForeground,
  }[tone];
  return <Text {...rest} style={[theme.typography[variant] as TextStyle, { color }, style]} />;
}

/**
 * A screen with safe areas and the theme's ground. Content scrolls UNDER the glass
 * tab bar and navigation bar; iOS adds the insets so nothing is hidden at rest
 * ("automatic"). Tabs keep edges={["top"]}; stack screens pass edges={[]}, because
 * their transparent navigation bar already accounts for the top.
 */
export function Screen({
  children,
  scroll = true,
  edges = ["top"],
  contentStyle,
}: {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const pad: ViewStyle = { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xxl, gap: theme.spacing.lg };
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {scroll ? (
        <ScrollView contentContainerStyle={[pad, contentStyle]} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, pad, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ paddingTop: theme.spacing.md, flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.md }}>
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="callout" tone="secondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  loading,
  disabled,
  accessibilityHint,
}: {
  label: string;
  onPress(): void;
  variant?: "primary" | "secondary" | "ghost";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  const { theme } = useTheme();
  const bg = variant === "primary" ? theme.colors.text : variant === "secondary" ? theme.colors.fill : "transparent";
  const fg = variant === "primary" ? theme.colors.background : theme.colors.text;
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderRadius: theme.radius.pill, opacity: off ? 0.5 : pressed ? 0.8 : 1, gap: theme.spacing.sm },
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <AppText variant="heading" style={{ color: fg }}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** A tappable row for navigation lists (no card around it — a hairline separates rows). */
export function ListRow({ icon, title, detail, onPress, last }: { icon: IconName; title: string; detail?: string; onPress(): void; last?: boolean }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          gap: theme.spacing.md,
          paddingVertical: theme.spacing.md,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.border,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <View style={[styles.rowIcon, { backgroundColor: theme.colors.fill, borderRadius: theme.radius.md }]}>
        <Icon name={icon} size={20} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="heading">{title}</AppText>
        {detail ? (
          <AppText variant="caption" tone="secondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
    </Pressable>
  );
}

/**
 * The deliberate "not built yet" state. It says so plainly — never sample posts,
 * users or numbers dressed up as real ones.
 */
export function PlaceholderState({ icon, title, body, tag = "Coming in a later phase" }: { icon: IconName; title: string; body: string; tag?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: theme.spacing.md, paddingVertical: theme.spacing.xxxl, paddingHorizontal: theme.spacing.xl }}>
      <View style={[styles.bigIcon, { backgroundColor: theme.colors.fill, borderRadius: theme.radius.pill }]}>
        <Icon name={icon} size={30} color={theme.colors.textSecondary} />
      </View>
      <AppText variant="title" style={{ textAlign: "center" }}>
        {title}
      </AppText>
      <AppText variant="callout" tone="secondary" style={{ textAlign: "center" }}>
        {body}
      </AppText>
      <View style={{ backgroundColor: theme.colors.fill, borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs }}>
        <AppText variant="label" tone="secondary">
          {tag.toUpperCase()}
        </AppText>
      </View>
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange(v: T): void; label: string }) {
  const { theme } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segmented, { backgroundColor: theme.colors.fill, borderRadius: theme.radius.pill, padding: theme.spacing.xxs }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={[styles.segment, { borderRadius: theme.radius.pill, backgroundColor: on ? theme.colors.surface : "transparent" }, on ? theme.shadows.card : null]}
          >
            <AppText variant="callout" style={{ fontWeight: on ? "600" : "400" }}>
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View accessibilityRole={tone === "error" ? "alert" : undefined} style={{ backgroundColor: theme.colors.fill, borderRadius: theme.radius.md, padding: theme.spacing.md, flexDirection: "row", gap: theme.spacing.sm }}>
      <Icon name={tone === "error" ? "alert-circle" : "information-circle"} size={18} color={tone === "error" ? theme.colors.danger : theme.colors.textSecondary} />
      <AppText variant="caption" tone={tone === "error" ? "danger" : "secondary"} style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 50, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  rowIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  bigIcon: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  segmented: { flexDirection: "row" },
  segment: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center" },
});
