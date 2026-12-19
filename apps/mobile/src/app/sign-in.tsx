import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { appleSignInAvailable, type AuthResult } from "@/auth/oauth";
import { AppText, Button, Divider, FrenzMark, Icon, Notice, Screen, Segmented, type IconName } from "@/components/ui";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

type Mode = "sign-in" | "register";

function Field({
  icon,
  secure,
  ...props
}: React.ComponentProps<typeof TextInput> & { icon: IconName; secure?: boolean }) {
  const { theme } = useTheme();
  const [hidden, setHidden] = useState(true);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
        backgroundColor: theme.colors.fill,
        borderRadius: theme.radius.md,
        paddingHorizontal: theme.spacing.lg,
        minHeight: 56,
      }}
    >
      <Icon name={icon} size={19} color={theme.colors.textSecondary} />
      <TextInput
        {...props}
        secureTextEntry={secure ? hidden : false}
        placeholderTextColor={theme.colors.textSecondary}
        style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16, paddingVertical: theme.spacing.md }}
      />
      {secure ? (
        <Pressable accessibilityRole="button" accessibilityLabel={hidden ? "Show password" : "Hide password"} onPress={() => setHidden((h) => !h)} hitSlop={10}>
          <Icon name={hidden ? "eye-outline" : "eye-off-outline"} size={19} color={theme.colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function SignInScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { theme } = useTheme();
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>(params.mode === "register" ? "register" : "sign-in");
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
        setInfo("Almost there — we've sent a confirmation link to your email. Open it, then sign in here.");
      }
    } finally {
      setBusy(null);
    }
  }

  const canSubmit = email.trim().length > 3 && password.length >= 6;
  const showApple = env.appleEnabled && appleReady && Platform.OS === "ios";

  return (
    <Screen edges={[]}>
      <View style={{ alignItems: "center", gap: theme.spacing.md, paddingTop: theme.spacing.lg }}>
        <FrenzMark size={64} />
        <AppText variant="display" style={{ textAlign: "center" }}>
          {mode === "sign-in" ? "Welcome back" : "Join Frenz"}
        </AppText>
        <AppText variant="body" tone="secondary" style={{ textAlign: "center", maxWidth: 300 }}>
          {mode === "sign-in" ? "Sign in with the account you use on frenzsave.com." : "One account for the app and frenzsave.com."}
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
        <Field
          icon="mail-outline"
          accessibilityLabel="Email"
          placeholder="Email address"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          value={email}
          onChangeText={setEmail}
        />
        <Field
          icon="lock-closed-outline"
          secure
          accessibilityLabel="Password"
          placeholder={mode === "sign-in" ? "Password" : "Create a password (6+ characters)"}
          autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
          textContentType={mode === "sign-in" ? "password" : "newPassword"}
          value={password}
          onChangeText={setPassword}
        />
      </View>

      {error ? <Notice tone="error">{error}</Notice> : null}
      {info ? <Notice tone="success">{info}</Notice> : null}

      <Button
        label={mode === "sign-in" ? "Sign in" : "Create account"}
        loading={busy === "email"}
        disabled={!canSubmit || busy !== null}
        onPress={() => void run("email", () => (mode === "sign-in" ? auth.signInWithEmail(email, password) : auth.registerWithEmail(email, password)))}
      />

      {env.googleEnabled || showApple ? (
        <View style={{ gap: theme.spacing.md }}>
          <Divider label="or continue with" />
          {showApple ? (
            <Button label="Sign in with Apple" icon="logo-apple" variant="ink" loading={busy === "apple"} disabled={busy !== null} onPress={() => void run("apple", auth.signInWithApple)} />
          ) : null}
          {env.googleEnabled ? (
            <Button label="Continue with Google" icon="logo-google" variant="outline" loading={busy === "google"} disabled={busy !== null} onPress={() => void run("google", auth.signInWithGoogle)} />
          ) : null}
        </View>
      ) : null}
      {/* the agreement Apple asks of an app with posts and chat (1.2): zero tolerance, in the guidelines themselves */}
      <AppText variant="caption" tone="secondary" style={{ textAlign: "center", marginTop: theme.spacing.md }}>
        {"By continuing, you agree to Frenz's "}
        <AppText variant="caption" style={{ color: theme.colors.accentInk }} onPress={() => router.push("/policy/community-guidelines")}>
          Community Guidelines
        </AppText>
        {", including zero tolerance for objectionable content and abusive users, and the "}
        <AppText variant="caption" style={{ color: theme.colors.accentInk }} onPress={() => router.push("/policy/ai-policy")}>
          AI Use Policy
        </AppText>
        .
      </AppText>
    </Screen>
  );
}
