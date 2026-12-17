/**
 * The bottom navigation: the SYSTEM tab bar, not a drawn imitation.
 * On iOS 26 the system draws it in Liquid Glass (it floats over content, refracts
 * what scrolls beneath it, and shrinks while scrolling down). On older iOS it is the
 * standard translucent bar; on Android the Material bottom navigation.
 */
import { NativeTabs } from "expo-router/native-tabs";

import { TABS } from "@/features/navigation/tabs";
import { useTheme } from "@/theme/ThemeProvider";

export default function TabsLayout() {
  const { theme } = useTheme();
  return (
    <NativeTabs
      minimizeBehavior="onScrollDown"
      tintColor={theme.colors.accentInk}
    >
      {TABS.map((t) => (
        <NativeTabs.Trigger key={t.name} name={t.name}>
          <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={t.sf} md={t.md} />
        </NativeTabs.Trigger>
      ))}
      {/* Reels: reached from Home's Reels tab, not its own bar item; the bar stays visible over it. */}
      <NativeTabs.Trigger name="reels" hidden />
    </NativeTabs>
  );
}
