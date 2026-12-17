import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { appleSignInAvailable, type AuthResult } from "@/auth/oauth";
import { AppText, Button, Notice, Screen, Segmented } from "@/components/ui";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

type Mode = "sign-in" | "register";

export default function SignInScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<null | "email" | "google" | "apple">(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [appleReady, setAppleReady] = useState(false);

  useEffect(() => {
    if (env.appleEnabled) void appleSignInAvailable().then(setAppleReady).catch(() => setAppleReady(false));
  }, []);

  useEffect(() => {
    if (auth.status === "signed-in") router.back();
  }, [auth.status, router]);

  async function run(kind: "email" | "google" | "apple", fn: () => Promise<AuthResult & { needsConfirmation?: boolean }>) {
    setBusy(kind);
    setError(null);
    setInfo(null);
    try {
      const res = await fn();
      if (!res.ok) {
        if (!res.cancelled) setError(res.message);
      } else if (res.needsConfirmation) {
        setInfo("Check your email for a confirmation link, then come back and sign in.");
      }
    } finally {
      setBusy(null);
    }
  }

  const input = {
    backgroundColor: theme.colors.fill,
    color: theme.colors.text,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    minHeight: 50,
    fontSize: theme.typography.body.fontSize,
  } as const;

  const canSubmit = email.trim().length > 3 && password.length >= 6;

  return (
    <Screen edges={["bottom"]}>
      <View style={{ gap: theme.spacing.xs, paddingTop: theme.spacing.sm }}>
        <AppText variant="largeTitle">{mode === "sign-in" ? "Welcome back" : "Join Frenz"}</AppText>
        <AppText variant="callout" tone="secondary">
          Your FrenzSave account works here too.
        </AppText>
      </View>

      <Segmented
        label="Sign in or create an account"
        options={[
          { value: "sign-in", label: "Sign in" },
          { value: "register", label: "Create account" },
        ]}
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
          setInfo(null);
        }}
      />

      <View style={{ gap: theme.spacing.md }}>
        <TextInput
          accessibilityLabel="Email"
          placeholder="Email"
          placeholderTextColor={theme.colors.textSecondary}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          value={email}
          onChangeText={setEmail}
          style={input}
        />
        <TextInput
          accessibilityLabel="Password"
          placeholder="Password"
          placeholderTextColor={theme.colors.textSecondary}
          secureTextEntry
          autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
          textContentType={mode === "sign-in" ? "password" : "newPassword"}
          value={password}
          onChangeText={setPassword}
          style={input}
        />
      </View>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {info ? <Notice>{info}</Notice> : null}

      <Button
        label={mode === "sign-in" ? "Sign in" : "Create account"}
        loading={busy === "email"}
        disabled={!canSubmit || busy !== null}
        onPress={() => void run("email", () => (mode === "sign-in" ? auth.signInWithEmail(email, password) : auth.registerWithEmail(email, password)))}
      />

      {env.googleEnabled || (env.appleEnabled && appleReady) ? (
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
            or
          </AppText>
          {env.appleEnabled && appleReady && Platform.OS === "ios" ? (
            <Button label="Sign in with Apple" icon="logo-apple" variant="secondary" loading={busy === "apple"} disabled={busy !== null} onPress={() => void run("apple", auth.signInWithApple)} />
          ) : null}
          {env.googleEnabled ? (
            <Button label="Continue with Google" icon="logo-google" variant="secondary" loading={busy === "google"} disabled={busy !== null} onPress={() => void run("google", auth.signInWithGoogle)} />
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
