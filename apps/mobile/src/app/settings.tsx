/**
 * Settings — the website's account settings on the phone (admin tools stay on the website). Each row opens a
 * section in app/account/[section].tsx; help pages open in the in-app browser.
 */
import { useRouter, type Href } from "expo-router";
import { Platform, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Card, ListRow, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { useLocks } from "@/lib/device-lock";
import { env } from "@/lib/env";
import { useTheme, type ThemeMode } from "@/theme/ThemeProvider";
import { openExternal } from "@/features/links/leave";
import { useMe } from "@/features/me/use-me";
import { isPaidPlan, planName } from "@/features/plan/pro-tour";
import { PlanBadgeRow } from "@/features/settings/PlanBadgeRow";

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

const web = (path: string) => () => void openExternal(`${env.apiBaseUrl}${path}`);

export default function SettingsScreen() {
  const router = useRouter();
  const { mode, setMode } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { locks } = useLocks();
  const me = useMe(signedIn ? (auth.session?.user.id ?? null) : null, signedIn);
  const paid = me.state.status === "ready" && isPaidPlan(me.state.me.plan) ? me.state.me.plan : null;
  const open = (section: string) => () => router.push(`/account/${section}` as Href);

  return (
    <Screen edges={[]}>
      <ScreenHeader title="Settings" />

      <Group title="Appearance">
        <Segmented label="Appearance" options={MODES} value={mode} onChange={setMode} />
      </Group>

      {signedIn ? (
        <>
          <Group title="Profile">
            <Card padded={false}>
              <ListRow icon="person-circle-outline" title="Edit profile" detail="Photo, cover, name, username, bio" onPress={() => router.push("/edit-profile")} />
              <ListRow icon="radio-button-on-outline" title="Online status" detail="Available, away, busy, invisible" onPress={open("status")} />
              {/* owner 2026-12-19: the plan badge's switch lives here, on by default (Privacy keeps the finer audience) */}
              <PlanBadgeRow last={!paid} />
              {paid ? <ListRow icon="diamond-outline" title={`Your ${planName(paid)} tour`} detail="Everything your plan gives you, and where to find it" onPress={() => router.push(`/pro-welcome?plan=${paid}` as Href)} last /> : null}
            </Card>
          </Group>

          <Group title="Your profile hub">
            <Card padded={false}>
              <ListRow icon="trophy-outline" title="Reputation" detail="Your rank, all ranks and how to rank up" onPress={() => router.push("/hub/reputation" as Href)} />
              <ListRow icon="ribbon-outline" title="Achievements" detail="What you've earned" onPress={() => router.push("/hub/achievements" as Href)} />
              <ListRow icon="pulse-outline" title="Profile health" detail="What to improve" onPress={() => router.push("/hub/health" as Href)} />
              <ListRow icon="hourglass-outline" title="Time capsules" detail="Notes to the future" onPress={() => router.push("/hub/capsules" as Href)} />
              <ListRow icon="book-outline" title="Private journal" detail="Only you can read it" onPress={() => router.push("/hub/journal" as Href)} last />
            </Card>
          </Group>

          <Group title="Privacy and notifications">
            <Card padded={false}>
              <ListRow icon="chatbubbles-outline" title="Message settings" detail="Who can message you, read receipts, message and gift alerts" onPress={open("messages")} />
              <ListRow icon="eye-off-outline" title="Privacy" detail="Who sees your activity and who can reach you" onPress={open("privacy")} />
              <ListRow icon="albums-outline" title="Stories" detail="Who sees them, replies, resharing, hide from people" onPress={open("stories")} />
              <ListRow icon="search-outline" title="Discovery" detail="How people can find you in search" onPress={open("discovery")} />
              <ListRow icon="warning-outline" title="18+ content" detail="Posts labelled 18+ in your feeds and Exclusive" onPress={open("mature")} />
              <ListRow icon="eye-off-outline" title="Ghost Mode" detail="Hide your online dot, typing, read receipts and more" onPress={open("ghost")} />
              <ListRow icon="notifications-outline" title="Notifications" detail="What you hear about, quiet hours, lock screen" onPress={open("notifications")} last />
            </Card>
          </Group>

          <Group title="Account">
            <Card padded={false}>
              <ListRow icon="phone-portrait-outline" title="Sessions and devices" detail="Where you're signed in" onPress={open("sessions")} />
              <ListRow icon="key-outline" title="Change password" onPress={open("password")} />
              <ListRow icon="scan-outline" title={Platform.OS === "ios" ? "Face ID & passcode" : "Unlock & PIN"} detail="Private History, wallet balance and payments" onPress={() => router.push("/security")} />
              <ListRow icon="lock-closed-outline" title="Private History" detail={locks.privateHistory ? `Locked with ${Platform.OS === "ios" ? "Face ID or passcode" : "your fingerprint or PIN"}` : "Not locked"} onPress={() => router.push("/security")} />
              <ListRow icon="download-outline" title="Your data and account" detail="Download your data or delete your account" onPress={open("data")} last />
            </Card>
          </Group>
        </>
      ) : null}

      <Group title="Help">
        <Card padded={false}>
          <ListRow icon="help-buoy-outline" title="Help and support" onPress={web("/help")} />
          <ListRow icon="people-outline" title="Community Guidelines" detail="What's allowed, reporting and blocking" onPress={() => router.push("/policy/community-guidelines")} />
          <ListRow icon="hardware-chip-outline" title="Frenz AI Use Policy" detail="What Frenz AI sends to AI providers and won't make" onPress={() => router.push("/policy/ai-policy")} />
          {Platform.OS === "ios" ? <ListRow icon="phone-portrait-outline" title="Frenz on iPhone" onPress={() => router.push("/policy/iphone")} /> : null}
          <ListRow icon="document-text-outline" title="Terms" onPress={web("/terms")} />
          <ListRow icon="shield-outline" title="Privacy policy" onPress={web("/privacy")} last />
        </Card>
      </Group>

      {signedIn ? (
        <Card padded={false}>
          <ListRow icon="log-out-outline" title="Sign out" tone="danger" last onPress={() => void auth.signOut().then(() => router.back())} />
        </Card>
      ) : null}
    </Screen>
  );
}
