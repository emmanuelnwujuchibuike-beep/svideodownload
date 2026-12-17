import { useRouter } from "expo-router";
import { View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Button, Notice, Screen, Segmented } from "@/components/ui";
import { useTheme, type ThemeMode } from "@/theme/ThemeProvider";

const MODES: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export default function SettingsScreen() {
  const router = useRouter();
  const { theme, mode, setMode } = useTheme();
  const auth = useAuth();

  return (
    <Screen edges={["bottom"]}>
      <View style={{ gap: theme.spacing.sm, paddingTop: theme.spacing.md }}>
        <AppText variant="heading">Appearance</AppText>
        <Segmented label="Appearance" options={MODES} value={mode} onChange={setMode} />
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="heading">Account</AppText>
        <Notice>
          Sessions, devices, security, Private History and account deletion are being connected to the app. Until then, manage them on frenzsave.com.
        </Notice>
      </View>

      {auth.status === "signed-in" ? (
        <Button
          label="Sign out"
          variant="secondary"
          icon="log-out-outline"
          onPress={() =>
            void auth.signOut().then(() => {
              router.back();
            })
          }
        />
      ) : null}
    </Screen>
  );
}
