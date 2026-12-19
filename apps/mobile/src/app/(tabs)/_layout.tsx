/**
 * The bottom navigation: the SYSTEM tab bar, not a drawn imitation.
 * On iOS 26 the system draws it in Liquid Glass (it floats over content, refracts
 * what scrolls beneath it, and shrinks while scrolling down). On older iOS it is the
 * standard translucent bar; on Android the Material bottom navigation.
 */
import { NativeTabs } from "expo-router/native-tabs";
import { useEffect, useState } from "react";
import { Image } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useMe } from "@/features/me/use-me";
import { meTabIconSource, meTabIconUrl } from "@/features/navigation/me-tab";
import { TABS } from "@/features/navigation/tabs";
import { useProTourTrigger } from "@/features/plan/use-pro-tour";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

export default function TabsLayout() {
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const me = useMe(signedIn ? (auth.session?.user.id ?? null) : null, signedIn);
  // the Pro / Business welcome tour, once per plan (owner 2026-12-19)
  useProTourTrigger(signedIn ? (auth.session?.user.id ?? null) : null);
  // "Me" wears your photo, like WhatsApp; until it loads, or with no photo, the person symbol stays.
  const want =
    me.state.status === "ready" ? meTabIconUrl(env.apiBaseUrl, me.state.me.userId, me.state.me.profile?.avatarUrl) : null;
  // The picture is shown only once it has loaded (owner 2026-12-19: "the profile me button is showing blank"): the
  // system tab bar draws a picture that fails as NOTHING, so until it is here — or if it never comes — the symbol stays.
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (!want) return;
    let live = true;
    Image.prefetch(want).then(
      (ok) => live && setLoaded(ok ? want : null),
      () => live && setLoaded(null),
    );
    return () => {
      live = false;
    };
  }, [want]);
  const face = want && loaded === want ? want : null;
  return (
    <NativeTabs
      minimizeBehavior="onScrollDown"
      tintColor={theme.colors.accentInk}
    >
      {TABS.map((t) => (
        <NativeTabs.Trigger key={t.name} name={t.name}>
          <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
          {t.name === "profile" && face ? (
            <NativeTabs.Trigger.Icon src={meTabIconSource(face)} renderingMode="original" />
          ) : (
            <NativeTabs.Trigger.Icon sf={t.sf} md={t.md} />
          )}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
