import { setAudioModeAsync } from "expo-audio";
import { useFonts } from "expo-font";
import { Stack, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { AppLoader } from "@/components/AppLoader";
import { useAge } from "@/features/exclusive/age-store";
import { needsAgeScreen } from "@/features/exclusive/exclusive-rules";
import { hydrateFeeds } from "@/features/feed/feed-disk";
import { loaderReady } from "@/lib/app-loader-rules";
import { canDrawLiquidGlass } from "@/components/Glass";
import { FONT_ASSETS, fonts } from "@/theme/fonts";
import { ThemeProvider, useTheme } from "@/theme/ThemeProvider";

// Hold the splash until the Frenz fonts are in, so text never flashes in the system font.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/*
  The navigation bar is the system's. On iOS it is transparent so content scrolls
  under it: iOS 26 draws the back button and bar items as Liquid Glass and fades the
  edge itself; older iOS gets the standard blurred bar instead. Android and the web
  preview keep a solid bar in the page colour.
*/
const IOS = Platform.OS === "ios";
const GLASS = canDrawLiquidGlass();

/*
  Frenz is 18+ (owner, 2026-12-19): a signed-in member who hasn't confirmed their age answers the check before using
  the app. Unknown (the read failed or is on its way) never blocks: the server refuses Mature content on its own.
*/
function AgeGate() {
  const auth = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const age = useAge(auth.status === "signed-in" ? (auth.session?.user.id ?? null) : null);
  const onAge = segments[0] === "age";
  useEffect(() => {
    if (needsAgeScreen(age) && !onAge) router.replace("/age");
  }, [age, onAge, router]);
  return null;
}

function RootStack() {
  const { theme } = useTheme();
  return (
    <>
      <AgeGate />
      <StatusBar style={theme.scheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerTransparent: IOS,
          headerBlurEffect:
            IOS && !GLASS
              ? theme.scheme === "dark"
                ? "systemChromeMaterialDark"
                : "systemChromeMaterialLight"
              : undefined,
          headerStyle: IOS
            ? undefined
            : { backgroundColor: theme.colors.background },
          headerTintColor: theme.colors.text,
          headerTitleStyle: { fontFamily: fonts.heading, fontSize: 17 },
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="sign-in"
          options={{ title: "", presentation: "modal" }}
        />
        <Stack.Screen name="scan-rewatch" options={{ title: "" }} />
        <Stack.Screen name="multi-save" options={{ title: "" }} />
        <Stack.Screen name="wallpapers" options={{ title: "" }} />
        <Stack.Screen name="reels" options={{ headerShown: false, animation: "fade_from_bottom" }} />
        <Stack.Screen name="create/post" options={{ title: "" }} />
        <Stack.Screen name="create/reel" options={{ title: "" }} />
        <Stack.Screen name="create/story" options={{ title: "" }} />
        <Stack.Screen name="settings" options={{ title: "" }} />
        <Stack.Screen name="security" options={{ title: "" }} />
        <Stack.Screen name="friends" options={{ title: "" }} />
        <Stack.Screen name="friends-list" options={{ title: "" }} />
        <Stack.Screen name="wallet" options={{ title: "" }} />
        <Stack.Screen name="store" options={{ title: "" }} />
        <Stack.Screen name="ads" options={{ title: "" }} />
        <Stack.Screen name="promote" options={{ title: "" }} />
        <Stack.Screen name="topups" options={{ title: "" }} />
        <Stack.Screen name="u/[handle]" options={{ title: "" }} />
        <Stack.Screen name="search" options={{ title: "" }} />
        <Stack.Screen name="explore-topic" options={{ title: "" }} />
        <Stack.Screen name="account/[section]" options={{ title: "" }} />
        <Stack.Screen name="chat/[id]" options={{ title: "" }} />
        <Stack.Screen name="secret/[id]" options={{ title: "" }} />
        <Stack.Screen name="ai-video" options={{ title: "" }} />
        <Stack.Screen name="ai-lip-sync" options={{ title: "" }} />
        <Stack.Screen name="ai-voice-clone" options={{ title: "" }} />
        <Stack.Screen name="ai-chat" options={{ title: "Frenz AI" }} />
        <Stack.Screen name="ai-write" options={{ title: "" }} />
        <Stack.Screen name="policy/[id]" options={{ title: "" }} />
        <Stack.Screen name="edit-profile" options={{ title: "" }} />
        <Stack.Screen name="hub/[key]" options={{ title: "" }} />
        <Stack.Screen name="post/[id]" options={{ title: "" }} />
        {/* Explore's videos: a quick fade straight into the already-playing video (app/watch.tsx) */}
        <Stack.Screen name="watch" options={{ headerShown: false, animation: "fade", animationDuration: 160 }} />
        <Stack.Screen name="history" options={{ title: "" }} />
        <Stack.Screen name="age" options={{ headerShown: false, gestureEnabled: false, animation: "fade" }} />
        <Stack.Screen name="exclusive" options={{ title: "" }} />
        <Stack.Screen name="exclusive-dashboard" options={{ title: "Dashboard" }} />
        <Stack.Screen name="exclusive-new" options={{ title: "New exclusive post" }} />
        <Stack.Screen name="pro-welcome" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade" }} />
        <Stack.Screen name="reward-ad" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade", gestureEnabled: false }} />
        <Stack.Screen name="exclusive-post" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade" }} />
        <Stack.Screen name="story" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade", animationDuration: 140 }} />
        <Stack.Screen name="history-view" options={{ headerShown: false, presentation: "fullScreenModal", animation: "fade" }} />
        <Stack.Screen
          name="arcade"
          options={{
            headerShown: false,
            presentation: "formSheet",
            sheetAllowedDetents: [0.42],
            sheetGrabberVisible: true,
            sheetCornerRadius: 26,
          }}
        />
      </Stack>
    </>
  );
}

/** The app, with the loader over it until the saved sign-in has been read (components/AppLoader.tsx). */
function App({ fonts }: { fonts: { loaded: boolean; error: boolean } }) {
  const auth = useAuth();
  return (
    <>
      <RootStack />
      <AppLoader ready={loaderReady(fonts, auth.status)} />
    </>
  );
}

// The feed lists saved last time, read while the loader shows (features/feed/feed-disk.ts).
void hydrateFeeds();

export default function RootLayout() {
  const [loaded, error] = useFonts(FONT_ASSETS);

  // The native splash hands over to the loader (same F, same place) as soon as there's something to draw.
  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => undefined);
    // Sound you turn on (a feed video, a voice note) plays even with the iPhone's silent switch on, as in every
    // social app; nothing plays until you ask for it.
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <App fonts={{ loaded, error: !!error }} />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
