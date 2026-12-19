/**
 * Frenz building blocks, styled after the website's Frenz designs
 * (design/*.dc.html): Sora headings, Hanken body, the blue → violet button, white
 * cards with a lilac hairline, violet icon chips, gradient feature tiles.
 * Every colour, size and radius comes from the theme — no hex values in screens.
 */
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets, type Edge } from "react-native-safe-area-context";

import { useTheme } from "@/theme/ThemeProvider";
import type { TypeVariant } from "@/theme/theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

export function Icon({
  name,
  size = 22,
  color,
}: {
  name: IconName;
  size?: number;
  color?: ComponentProps<typeof Ionicons>["color"];
}) {
  const { theme } = useTheme();
  return (
    <Ionicons name={name} size={size} color={color ?? theme.colors.text} />
  );
}

export type Tone =
  | "primary"
  | "secondary"
  | "accent"
  | "danger"
  | "onGradient"
  | "onGradientMuted";

export function AppText({
  variant = "body",
  tone = "primary",
  style,
  ...rest
}: TextProps & { variant?: TypeVariant; tone?: Tone }) {
  const { theme } = useTheme();
  const color = {
    primary: theme.colors.text,
    secondary: theme.colors.textSecondary,
    accent: theme.colors.accentInk,
    danger: theme.colors.danger,
    onGradient: theme.colors.onGradient,
    onGradientMuted: theme.colors.onGradientMuted,
  }[tone];
  return (
    <Text
      {...rest}
      style={[theme.typography[variant] as TextStyle, { color }, style]}
    />
  );
}

/**
 * Space to leave at the top of a scrolling tab screen. On iOS the scroll view's own
 * automatic insets keep content clear of the status bar at rest and let it scroll
 * UNDER the status bar (no fixed strip); Android and web have no such inset, so
 * the content gets the status-bar height as padding instead.
 */
export function useScrollTopPad(topEdge: boolean): number {
  const insets = useSafeAreaInsets();
  return topEdge && Platform.OS !== "ios" ? insets.top : 0;
}

/**
 * A scrolling screen on the theme's ground. Content scrolls under the status bar,
 * the glass tab bar and the navigation bar, with iOS keeping it clear at rest.
 * Tabs keep edges={["top"]}; stack screens pass edges={[]} (their bar handles the top).
 */
export function Screen({
  children,
  edges = ["top"],
  contentStyle,
  fullBleed,
  scrollY,
}: {
  children: ReactNode;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
  /** Content draws edge to edge from the very top (a cover); the screen handles the status bar itself. */
  fullBleed?: boolean;
  /** Follows the scroll on the native driver, for a cover that stretches when the page is pulled down. */
  scrollY?: Animated.Value;
}) {
  const { theme } = useTheme();
  const topPad = useScrollTopPad(edges.includes("top") && !fullBleed);
  const Scroller = scrollY ? Animated.ScrollView : ScrollView;
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Scroller
        keyboardShouldPersistTaps="handled"
        {...(scrollY ? { scrollEventThrottle: 16, onScroll: Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }) } : null)}
        contentInsetAdjustmentBehavior={fullBleed ? "never" : "automatic"}
        // With insets off, leave room for the floating tab bar by hand.
        contentContainerStyle={{
          paddingTop: topPad,
          paddingBottom: fullBleed ? 120 : theme.spacing.xxxl,
        }}
      >
        <View
          style={[
            { paddingHorizontal: theme.spacing.lg, gap: theme.spacing.xl },
            contentStyle,
          ]}
        >
          {children}
        </View>
      </Scroller>
    </View>
  );
}

export function ScreenHeader({
  title,
  subtitle,
  right,
  display,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  display?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        paddingTop: theme.spacing.sm,
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
      }}
    >
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        <AppText
          variant={display ? "display" : "largeTitle"}
          accessibilityRole="header"
        >
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="callout" tone="secondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right ? (
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          {right}
        </View>
      ) : null}
    </View>
  );
}

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: { label: string; onPress(): void };
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <AppText variant="title">{title}</AppText>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          hitSlop={10}
        >
          <AppText variant="bodyStrong" tone="accent">
            {action.label}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export type ButtonVariant = "primary" | "ink" | "outline";

/**
 * primary — the blue → violet gradient with a soft violet glow (main action)
 * ink     — solid ink, like the website's Edit profile
 * outline — white with a lilac hairline, like Share profile
 */
export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  loading,
  disabled,
  accessibilityHint,
  flex,
  size = "md",
}: {
  label: string;
  onPress(): void;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  flex?: boolean;
  /** "sm": a compact row button (a visitor's profile actions) — 40 tall instead of 54. */
  size?: "md" | "sm";
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const fg =
    variant === "primary"
      ? c.onGradient
      : variant === "ink"
        ? c.background
        : c.text;
  const off = !!(disabled || loading);
  const small = size === "sm";
  const body = (
    <>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : icon ? (
        <Icon name={icon} size={small ? 16 : 19} color={fg} />
      ) : null}
      <AppText variant={small ? "bodyStrong" : "button"} numberOfLines={1} style={{ color: fg }}>
        {label}
      </AppText>
    </>
  );
  const shape: ViewStyle = {
    minHeight: small ? 40 : 54,
    borderRadius: small ? theme.radius.md : theme.radius.lg,
    paddingHorizontal: small ? theme.spacing.md : theme.spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.sm,
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        { opacity: off ? 0.5 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        flex ? { flex: 1 } : null,
        variant === "primary" && !off ? theme.shadows.glow : null,
      ]}
    >
      {variant === "primary" ? (
        <LinearGradient
          colors={c.gradientButton}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={shape}
        >
          {body}
        </LinearGradient>
      ) : (
        <View
          style={[
            shape,
            variant === "ink"
              ? { backgroundColor: c.text }
              : {
                  backgroundColor: c.surface,
                  borderWidth: 1,
                  borderColor: c.border,
                },
          ]}
        >
          {body}
        </View>
      )}
    </Pressable>
  );
}

/** White card with the lilac hairline (the website's `frenz-card` + `frenz-line`). */
export function Card({
  children,
  style,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.lg,
          borderWidth: 1,
          borderColor: theme.colors.border,
        },
        padded
          ? { padding: theme.spacing.lg }
          : { paddingHorizontal: theme.spacing.lg },
        theme.shadows.card,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A rounded-square icon on a soft violet fill. */
export function IconChip({
  name,
  size = 40,
  tone = "accent",
}: {
  name: IconName;
  size?: number;
  tone?: "accent" | "neutral" | "danger";
}) {
  const { theme } = useTheme();
  const bg = tone === "accent" ? theme.colors.accentSoft : theme.colors.fill;
  const fg =
    tone === "accent"
      ? theme.colors.accentInk
      : tone === "danger"
        ? theme.colors.danger
        : theme.colors.textSecondary;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.32),
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={name} size={Math.round(size * 0.5)} color={fg} />
    </View>
  );
}

/** A row inside a Card. `soon` rows are shown but not tappable, and say so. */
export function ListRow({
  icon,
  title,
  detail,
  onPress,
  last,
  soon,
  tone,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  onPress?: () => void;
  last?: boolean;
  soon?: boolean;
  tone?: "danger";
}) {
  const { theme } = useTheme();
  const interactive = !!onPress && !soon;
  return (
    <Pressable
      accessibilityRole={interactive ? "button" : undefined}
      accessibilityLabel={soon ? `${title}, coming soon` : title}
      accessibilityState={{ disabled: !interactive }}
      disabled={!interactive}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        paddingVertical: 13,
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.border,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <IconChip
        name={icon}
        size={36}
        tone={tone === "danger" ? "danger" : soon ? "neutral" : "accent"}
      />
      <View style={{ flex: 1, gap: 1 }}>
        <AppText
          variant="bodyStrong"
          tone={tone === "danger" ? "danger" : soon ? "secondary" : "primary"}
        >
          {title}
        </AppText>
        {detail ? (
          <AppText variant="caption" tone="secondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      {soon ? (
        <Badge label="Soon" tone="neutral" />
      ) : interactive ? (
        <Icon
          name="chevron-forward"
          size={18}
          color={theme.colors.textSecondary}
        />
      ) : null}
    </Pressable>
  );
}

export function Badge({
  label,
  tone = "accent",
  center,
}: {
  label: string;
  tone?: "accent" | "neutral" | "onGradient";
  center?: boolean;
}) {
  const { theme } = useTheme();
  const bg =
    tone === "neutral"
      ? theme.colors.fill
      : tone === "onGradient"
        ? theme.colors.onGradientSoft
        : theme.colors.accentSoft;
  const fg =
    tone === "neutral"
      ? theme.colors.textSecondary
      : tone === "onGradient"
        ? theme.colors.onGradient
        : theme.colors.accentInk;
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: theme.radius.pill,
        paddingHorizontal: 9,
        paddingVertical: 3,
        alignSelf: center ? "center" : "flex-start",
      }}
    >
      <AppText variant="label" style={{ color: fg }}>
        {label.toUpperCase()}
      </AppText>
    </View>
  );
}

/** A gradient feature tile (the website's AI Studio / Wallpapers tiles). */
export function FeatureTile({
  title,
  subtitle,
  icon,
  colors,
  onPress,
  badge,
}: {
  title: string;
  subtitle: string;
  icon: IconName;
  colors: [string, string];
  onPress(): void;
  badge?: string;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          borderRadius: theme.radius.lg,
          padding: theme.spacing.lg,
          minHeight: 156,
          justifyContent: "space-between",
          overflow: "hidden",
        }}
      >
        {/* Two soft discs for depth: static, no blur, no animation (the website's no-heat rule). */}
        <View
          style={{
            position: "absolute",
            width: 140,
            height: 140,
            borderRadius: 70,
            right: -44,
            top: -46,
            backgroundColor: c.onGradientSoft,
          }}
        />
        <View
          style={{
            position: "absolute",
            width: 76,
            height: 76,
            borderRadius: 38,
            right: 30,
            bottom: -40,
            backgroundColor: c.onGradientFaint,
          }}
        />
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 13,
              backgroundColor: c.onGradientSoft,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={icon} size={21} color={c.onGradient} />
          </View>
          {badge ? <Badge label={badge} tone="onGradient" /> : null}
        </View>
        <View style={{ gap: 2 }}>
          <AppText
            variant="heading"
            tone="onGradient"
            style={{ fontSize: 17, lineHeight: 22 }}
          >
            {title}
          </AppText>
          <AppText variant="caption" tone="onGradientMuted">
            {subtitle}
          </AppText>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

/** The friendly "not here yet" state: a soft violet icon, a title and one line. Never sample data. */
export function EmptyState({
  icon,
  title,
  body,
  tag = "Coming soon",
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  tag?: string | null;
  action?: ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        alignItems: "center",
        gap: theme.spacing.md,
        paddingVertical: theme.spacing.xxl,
        paddingHorizontal: theme.spacing.md,
      }}
    >
      <View
        style={{
          width: 78,
          height: 78,
          borderRadius: 39,
          backgroundColor: theme.colors.accentSoft,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={32} color={theme.colors.accentInk} />
      </View>
      <AppText variant="title" style={{ textAlign: "center" }}>
        {title}
      </AppText>
      <AppText
        variant="callout"
        tone="secondary"
        style={{ textAlign: "center", maxWidth: 300 }}
      >
        {body}
      </AppText>
      {tag ? <Badge label={tag} center /> : null}
      {action ? (
        <View style={{ alignSelf: "stretch", marginTop: theme.spacing.xs }}>
          {action}
        </View>
      ) : null}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; icon?: IconName }[];
  value: T;
  onChange(v: T): void;
  label: string;
}) {
  const { theme } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: "row",
        backgroundColor: theme.colors.fill,
        borderRadius: theme.radius.md,
        padding: 4,
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={[
              {
                flex: 1,
                minHeight: 42,
                borderRadius: theme.radius.sm,
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "row",
                gap: 6,
              },
              on
                ? [
                    { backgroundColor: theme.colors.surface },
                    theme.shadows.card,
                  ]
                : null,
            ]}
          >
            {o.icon ? (
              <Icon
                name={o.icon}
                size={16}
                color={on ? theme.colors.text : theme.colors.textSecondary}
              />
            ) : null}
            <AppText
              variant="bodyStrong"
              style={{
                fontSize: 14,
                color: on ? theme.colors.text : theme.colors.textSecondary,
              }}
            >
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "success";
  children: ReactNode;
}) {
  const { theme } = useTheme();
  const icon: IconName =
    tone === "error"
      ? "alert-circle"
      : tone === "success"
        ? "checkmark-circle"
        : "information-circle";
  const color =
    tone === "error"
      ? theme.colors.danger
      : tone === "success"
        ? theme.colors.accentInk
        : theme.colors.textSecondary;
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : undefined}
      style={{
        backgroundColor:
          tone === "info" ? theme.colors.fill : theme.colors.accentSoft,
        borderRadius: theme.radius.md,
        padding: theme.spacing.md,
        flexDirection: "row",
        gap: theme.spacing.sm,
      }}
    >
      <Icon name={icon} size={18} color={color} />
      <AppText
        variant="callout"
        style={{
          flex: 1,
          fontSize: 14,
          lineHeight: 20,
          color: tone === "error" ? theme.colors.danger : theme.colors.text,
        }}
      >
        {children}
      </AppText>
    </View>
  );
}

/**
 * A round avatar with the brand-gradient ring. Shows the photo when there is one. Given the person's `handle`, a tap
 * opens their profile at once (owner 2026-12-18: every avatar, in chat, comments, the feed, anywhere, opens the
 * person's profile).
 */
export function Avatar({
  handle,
  onOpen,
  ...rest
}: {
  uri?: string | null;
  size?: number;
  ring?: boolean;
  label: string;
  handle?: string | null;
  /** Runs just before the profile opens, e.g. to close the sheet the avatar sits in. */
  onOpen?(): void;
}) {
  if (!handle) return <AvatarFace {...rest} />;
  return (
    <ProfileLink handle={handle} name={rest.label} onOpen={onOpen}>
      <AvatarFace {...rest} />
    </ProfileLink>
  );
}

function ProfileLink({ handle, name, onOpen, children }: { handle: string; name: string; onOpen?: () => void; children: ReactNode }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open profile: ${name.replace(/'s photo$/, "")}`}
      hitSlop={4}
      onPress={() => {
        onOpen?.();
        router.push({ pathname: "/u/[handle]", params: { handle } });
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
    >
      {children}
    </Pressable>
  );
}

function AvatarFace({
  uri,
  size = 72,
  ring = true,
  label,
}: {
  uri?: string | null;
  size?: number;
  ring?: boolean;
  label: string;
}) {
  const { theme } = useTheme();
  const inner = size - (ring ? 8 : 0);
  const face = uri ? (
    <Image
      source={{ uri }}
      accessibilityLabel={label}
      style={{
        width: inner,
        height: inner,
        borderRadius: inner / 2,
        backgroundColor: theme.colors.fill,
      }}
    />
  ) : (
    <View
      accessibilityLabel={label}
      style={{
        width: inner,
        height: inner,
        borderRadius: inner / 2,
        backgroundColor: theme.colors.accentSoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon
        name="person"
        size={Math.round(inner * 0.46)}
        color={theme.colors.accentInk}
      />
    </View>
  );
  if (!ring) return face;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: theme.colors.accent,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: size - 4,
          height: size - 4,
          borderRadius: (size - 4) / 2,
          backgroundColor: theme.colors.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {face}
      </View>
    </View>
  );
}

/** The Frenz mark (from public/icon-1024.png, transparent background). */
export function FrenzMark({ size = 36 }: { size?: number }) {
  return (
    <Image
      source={require("../../assets/splash-icon.png")}
      accessibilityLabel="Frenz"
      style={{ width: size, height: size }}
      resizeMode="contain"
    />
  );
}

export function Divider({ label }: { label?: string }) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
      }}
    >
      <View
        style={{
          flex: 1,
          height: StyleSheet.hairlineWidth,
          backgroundColor: theme.colors.border,
        }}
      />
      {label ? (
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
      ) : null}
      <View
        style={{
          flex: 1,
          height: StyleSheet.hairlineWidth,
          backgroundColor: theme.colors.border,
        }}
      />
    </View>
  );
}
