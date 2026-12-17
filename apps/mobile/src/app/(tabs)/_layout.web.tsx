// Web preview only: browsers have no system tab bar, so the web uses Expo Router's
// JS tabs. iOS and Android use the native system tab bar (_layout.tsx).
import { Tabs } from "expo-router";

import { Icon } from "@/components/ui";
import { TABS } from "@/features/navigation/tabs";
import { useTheme } from "@/theme/ThemeProvider";

export default function TabsLayoutWeb() {
  const { theme } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.text,
        tabBarInactiveTintColor: theme.colors.tabInactive,
        tabBarStyle: { backgroundColor: theme.colors.background, borderTopColor: theme.colors.border },
        tabBarLabelStyle: { fontSize: theme.typography.label.fontSize, lineHeight: theme.typography.label.lineHeight, fontWeight: theme.typography.label.fontWeight },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ focused, color }) => <Icon name={focused ? t.web.selected : t.web.default} color={typeof color === "string" ? color : undefined} size={24} />,
          }}
        />
      ))}
    </Tabs>
  );
}
