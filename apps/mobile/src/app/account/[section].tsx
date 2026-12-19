/**
 * One Settings section (Settings → Privacy, Notifications, …). The sections live in features/settings; this
 * route only picks one by name and gives it the screen and header. Signed out, it asks to sign in.
 */
import { useLocalSearchParams, useRouter } from "expo-router";
import { KeyboardAvoidingView, Platform } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Button, Notice, Screen, ScreenHeader } from "@/components/ui";
import {
  DataSection,
  DiscoverySection,
  GhostSection,
  MatureSection,
  MessagesSection,
  NotificationsSection,
  PasswordSection,
  PrivacySection,
  SessionsSection,
  StatusSection,
  StoriesSection,
} from "@/features/settings/sections";

const SECTIONS = {
  privacy: "Privacy",
  notifications: "Notifications",
  status: "Online status",
  sessions: "Sessions and devices",
  password: "Change password",
  data: "Your data and account",
  messages: "Message settings",
  stories: "Stories",
  discovery: "Discovery",
  mature: "Mature content",
  ghost: "Ghost Mode",
} as const;
type Section = keyof typeof SECTIONS;

export default function AccountSectionScreen() {
  const router = useRouter();
  const auth = useAuth();
  const { section } = useLocalSearchParams<{ section: string }>();
  const key = (section && section in SECTIONS ? section : null) as Section | null;

  const body = !key ? (
    <Notice tone="error">This setting doesn&apos;t exist.</Notice>
  ) : auth.status !== "signed-in" ? (
    <Button label="Sign in" onPress={() => router.push("/sign-in")} />
  ) : key === "privacy" ? (
    <PrivacySection />
  ) : key === "notifications" ? (
    <NotificationsSection />
  ) : key === "status" ? (
    <StatusSection />
  ) : key === "sessions" ? (
    <SessionsSection />
  ) : key === "messages" ? (
    <MessagesSection />
  ) : key === "stories" ? (
    <StoriesSection />
  ) : key === "discovery" ? (
    <DiscoverySection />
  ) : key === "mature" ? (
    <MatureSection />
  ) : key === "ghost" ? (
    <GhostSection />
  ) : key === "password" ? (
    <PasswordSection onDone={() => router.back()} />
  ) : (
    <DataSection />
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={[]}>
        <ScreenHeader title={key ? SECTIONS[key] : "Settings"} />
        {body}
      </Screen>
    </KeyboardAvoidingView>
  );
}
