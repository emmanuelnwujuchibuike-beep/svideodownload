/**
 * The bottom navigation: the SYSTEM tab bar, not a drawn imitation.
 * On iOS 26 the system draws it in Liquid Glass (it floats over content, refracts
 * what scrolls beneath it, and shrinks while scrolling down). On older iOS it is the
 * standard translucent bar; on Android the Material bottom navigation.
 */
import { NativeTabs } from "expo-router/native-tabs";

import { useAuth } from "@/auth/AuthProvider";
import { useMe } from "@/features/me/use-me";
import { meTabIconUrl } from "@/features/navigation/me-tab";
import { TABS } from "@/features/navigation/tabs";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

export default function TabsLayout() {
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const me = useMe(signedIn ? (auth.session?.user.id ?? null) : null, signedIn);
  // "Me" wears your photo, like WhatsApp; until it loads, or with no photo, the person symbol stays.
  const face =
    me.state.status === "ready" ? meTabIconUrl(env.apiBaseUrl, me.state.me.userId, me.state.me.profile?.avatarUrl) : null;
  return (
    <NativeTabs
      minimizeBehavior="onScrollDown"
      tintColor={theme.colors.accentInk}
    >
      {TABS.map((t) => (
        <NativeTabs.Trigger key={t.name} name={t.name}>
          <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
          {t.name === "profile" && face ? (
            <NativeTabs.Trigger.Icon src={{ uri: face }} renderingMode="original" />
          ) : (
            <NativeTabs.Trigger.Icon sf={t.sf} md={t.md} />
          )}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
