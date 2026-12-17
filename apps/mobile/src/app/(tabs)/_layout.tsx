import { Tabs } from "expo-router";

import { Icon, type IconName } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

const TABS: { name: string; title: string; icon: IconName; iconActive: IconName }[] = [
  { name: "index", title: "Home", icon: "home-outline", iconActive: "home" },
  { name: "explore", title: "Explore", icon: "compass-outline", iconActive: "compass" },
  { name: "create", title: "Create", icon: "add-circle-outline", iconActive: "add-circle" },
  { name: "messages", title: "Messages", icon: "chatbubbles-outline", iconActive: "chatbubbles" },
  { name: "profile", title: "Profile", icon: "person-circle-outline", iconActive: "person-circle" },
];

export default function TabsLayout() {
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
            tabBarIcon: ({ focused, color }) => <Icon name={focused ? t.iconActive : t.icon} color={typeof color === "string" ? color : undefined} size={24} />,
          }}
        />
      ))}
    </Tabs>
  );
}
