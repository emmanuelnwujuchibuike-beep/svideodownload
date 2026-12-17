import { useRouter } from "expo-router";
import { View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Card, ListRow, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { useTheme, type ThemeMode } from "@/theme/ThemeProvider";

const MODES: { value: ThemeMode; label: string; icon: "sunny-outline" | "moon-outline" | "phone-portrait-outline" }[] = [
  { value: "light", label: "Light", icon: "sunny-outline" },
  { value: "dark", label: "Dark", icon: "moon-outline" },
  { value: "system", label: "Auto", icon: "phone-portrait-outline" },
];

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="caption" tone="secondary" style={{ paddingHorizontal: theme.spacing.xs }}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { mode, setMode } = useTheme();
  const auth = useAuth();

  return (
    <Screen edges={[]} band>
      <ScreenHeader title="Settings" />

      <Group title="Appearance">
        <Segmented label="Appearance" options={MODES} value={mode} onChange={setMode} />
      </Group>

      <Group title="Account">
        <Card padded={false}>
          <ListRow icon="phone-portrait-outline" title="Sessions and devices" detail="Where you're signed in" soon />
          <ListRow icon="shield-checkmark-outline" title="Security" detail="Password, passkeys, two-step sign-in" soon />
          <ListRow icon="lock-closed-outline" title="Private History" detail="Protected with your PIN" soon />
          <ListRow icon="trash-outline" title="Delete account" detail="Permanently remove your account" soon last />
        </Card>
      </Group>

      <Group title="Help">
        <Card padded={false}>
          <ListRow icon="help-buoy-outline" title="Help and support" soon last />
        </Card>
      </Group>

      {auth.status === "signed-in" ? (
        <Card padded={false}>
          <ListRow icon="log-out-outline" title="Sign out" tone="danger" last onPress={() => void auth.signOut().then(() => router.back())} />
        </Card>
      ) : null}
    </Screen>
  );
}
