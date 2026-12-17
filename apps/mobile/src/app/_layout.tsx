import { Stack } from "expo-router";
import { Platform } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AuthProvider } from "@/auth/AuthProvider";
import { canDrawLiquidGlass } from "@/components/Glass";
import { ThemeProvider, useTheme } from "@/theme/ThemeProvider";

/*
  The navigation bar is the system's. On iOS it is transparent so content scrolls
  under it: iOS 26 draws the back button and bar items as Liquid Glass and fades the
  edge itself; older iOS gets the standard blurred bar instead. Android and the web
  preview keep a solid bar in the page colour.
*/
const IOS = Platform.OS === "ios";
const GLASS = canDrawLiquidGlass();

function RootStack() {
  const { theme } = useTheme();
  return (
    <>
      <StatusBar style={theme.scheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShadowVisible: false,
          headerTransparent: IOS,
          headerBlurEffect: IOS && !GLASS ? (theme.scheme === "dark" ? "systemChromeMaterialDark" : "systemChromeMaterialLight") : undefined,
          headerStyle: IOS ? undefined : { backgroundColor: theme.colors.background },
          headerTintColor: theme.colors.text,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ title: "", presentation: "modal" }} />
        <Stack.Screen name="scan-rewatch" options={{ title: "" }} />
        <Stack.Screen name="wallpapers" options={{ title: "" }} />
        <Stack.Screen name="settings" options={{ title: "Settings" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <RootStack />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
