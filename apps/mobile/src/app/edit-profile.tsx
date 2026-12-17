/**
 * Edit profile — the name, bio and website, saved to PATCH /api/profile (the same endpoint the website's
 * editor uses, which now also accepts the app's Bearer sign-in). The website's limits apply: name 40,
 * bio 280, and the website must be a full http(s) address. Photo and cover changes come later.
 */
import { FrenzsaveError, type OwnProfile } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  View,
} from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import {
  AppText,
  Avatar,
  Button,
  Notice,
  Screen,
  ScreenHeader,
} from "@/components/ui";
import { useOwnProfile } from "@/features/me/use-profile";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

function Field({
  label,
  value,
  onChange,
  max,
  multiline,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  max: number;
  multiline?: boolean;
  placeholder?: string;
  keyboardType?: "default" | "url";
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <AppText variant="caption" tone="secondary">
          {label}
        </AppText>
        <AppText variant="caption" tone="secondary">
          {value.length}/{max}
        </AppText>
      </View>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        maxLength={max}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textSecondary}
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === "url" ? "none" : "sentences"}
        autoCorrect={keyboardType !== "url"}
        style={{
          minHeight: multiline ? 110 : 52,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
          paddingHorizontal: 14,
          paddingTop: multiline ? 14 : 0,
          textAlignVertical: multiline ? "top" : "center",
          color: theme.colors.text,
          fontFamily: theme.typography.body.fontFamily,
          fontSize: 16,
        }}
      />
    </View>
  );
}

function Form({ p, onSaved }: { p: OwnProfile; onSaved(): void }) {
  const { theme } = useTheme();
  const [name, setName] = useState(p.displayName);
  const [bio, setBio] = useState(p.bio ?? "");
  const [website, setWebsite] = useState(p.website ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed =
    name !== p.displayName ||
    bio !== (p.bio ?? "") ||
    website !== (p.website ?? "");

  async function save() {
    const site = website.trim();
    const fullSite =
      site && !/^https?:\/\//i.test(site) ? `https://${site}` : site;
    setSaving(true);
    setError(null);
    try {
      await getApi().updateProfile({
        display_name: name.trim() || null,
        bio: bio.trim() || null,
        website: fullSite || null,
      });
      onSaved();
    } catch (e) {
      setError(
        e instanceof FrenzsaveError && e.message
          ? e.message
          : "Your changes didn't save. Try again.",
      );
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <View style={{ alignItems: "center", gap: 8 }}>
        <Avatar
          uri={p.avatarUrl}
          size={96}
          label={`${p.displayName}'s photo`}
        />
        <AppText variant="caption" tone="secondary">
          @{p.handle}
        </AppText>
      </View>
      <Field
        label="Name"
        value={name}
        onChange={setName}
        max={40}
        placeholder="Your name"
      />
      <Field
        label="Bio"
        value={bio}
        onChange={setBio}
        max={280}
        multiline
        placeholder="A line about you"
      />
      <Field
        label="Website"
        value={website}
        onChange={setWebsite}
        max={200}
        keyboardType="url"
        placeholder="yoursite.com"
      />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Notice>
        Changing your photo and cover from the app is coming next. For now you
        can change them on frenzsave.com.
      </Notice>
      <Button
        label={saving ? "Saving…" : "Save"}
        onPress={() => void save()}
        disabled={!changed || saving}
      />
    </View>
  );
}

export default function EditProfileScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { state } = useOwnProfile(auth.session?.user.id ?? null, signedIn);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Screen band>
        <ScreenHeader title="Edit profile" />
        {state.status === "ready" ? (
          <Form
            key={state.profile.id}
            p={state.profile}
            onSaved={() => router.back()}
          />
        ) : state.status === "error" ? (
          <Notice tone="error">{state.message}</Notice>
        ) : !signedIn ? (
          <Button label="Sign in" onPress={() => router.push("/sign-in")} />
        ) : (
          <ActivityIndicator
            style={{ marginTop: theme.spacing.xl }}
            color={theme.colors.textSecondary}
          />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
