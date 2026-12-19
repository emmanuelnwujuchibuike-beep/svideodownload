/**
 * Form pieces shared by Edit profile and the Settings screens: a labelled text field with a counter, a wrapping
 * row of choice chips (one of many), and a switch row. Colours come from the theme only.
 */
import type { ReactNode } from "react";
import { Pressable, Switch, TextInput, View } from "react-native";

import { AppText } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export function Field({
  label,
  value,
  onChange,
  max,
  multiline,
  placeholder,
  keyboardType,
  prefix,
  secure,
  hint,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  max: number;
  multiline?: boolean;
  placeholder?: string;
  keyboardType?: "default" | "url" | "number-pad" | "decimal-pad";
  /** Shown before the input, e.g. "@" for a username. */
  prefix?: string;
  secure?: boolean;
  hint?: string;
}) {
  const { theme } = useTheme();
  const plain = keyboardType === "url" || !!prefix || !!secure;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
        {secure ? null : (
          <AppText variant="caption" tone="secondary">
            {value.length}/{max}
          </AppText>
        )}
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: multiline ? "flex-start" : "center",
          minHeight: multiline ? 110 : 52,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          paddingHorizontal: 14,
        }}
      >
        {prefix ? <AppText tone="secondary">{prefix}</AppText> : null}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          maxLength={max}
          multiline={multiline}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textSecondary}
          keyboardType={keyboardType}
          secureTextEntry={secure}
          autoCapitalize={plain ? "none" : "sentences"}
          autoCorrect={!plain}
          style={{
            flex: 1,
            minHeight: multiline ? 110 : 52,
            paddingTop: multiline ? 14 : 0,
            textAlignVertical: multiline ? "top" : "center",
            color: theme.colors.text,
            fontFamily: theme.typography.body.fontFamily,
            fontSize: 16,
          }}
        />
      </View>
      {hint ? (
        <AppText variant="caption" tone="secondary">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

/** One of many, as wrapping chips. `allowNone` lets a second tap clear the choice. */
export function ChoiceChips<T extends string>({
  label,
  options,
  value,
  onChange,
  allowNone,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange(v: T | null): void;
  allowNone?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.label}
              onPress={() => onChange(on && allowNone ? null : o.value)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: theme.radius.pill,
                borderWidth: 1,
                borderColor: on ? theme.colors.brand : theme.colors.border,
                backgroundColor: on ? theme.colors.accentSoft : theme.colors.surface,
              }}
            >
              <AppText variant="caption" style={{ color: on ? theme.colors.accentInk : theme.colors.text }}>
                {o.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SwitchRow({
  title,
  detail,
  value,
  onChange,
  disabled,
  last,
}: {
  title: string;
  detail?: string;
  value: boolean;
  onChange(v: boolean): void;
  disabled?: boolean;
  last?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: theme.colors.border,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <AppText>{title}</AppText>
        {detail ? (
          <AppText variant="caption" tone="secondary">
            {detail}
          </AppText>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={title}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: theme.colors.brand, false: theme.colors.fill }}
      />
    </View>
  );
}

/** A titled group with a card background. */
export function FormGroup({ title, children, note }: { title?: string; children: ReactNode; note?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <AppText variant="caption" tone="secondary" style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>
          {title}
        </AppText>
      ) : null}
      <View
        style={{
          borderRadius: theme.radius.lg,
          backgroundColor: theme.colors.surface,
          borderWidth: 1,
          borderColor: theme.colors.border,
          paddingHorizontal: 16,
        }}
      >
        {children}
      </View>
      {note ? (
        <AppText variant="caption" tone="secondary">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}
