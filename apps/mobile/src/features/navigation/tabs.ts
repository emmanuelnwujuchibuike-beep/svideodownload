/**
 * The five tabs, shared by the native (iOS/Android) and web layouts so the two
 * can never list different tabs. Icon names per platform:
 *   sf  — SF Symbols (iOS system tab bar, Liquid Glass on iOS 26)
 *   md  — Material Symbols (Android system tab bar)
 *   web — Ionicons for the web preview
 */
import type { AndroidSymbol } from "expo-symbols";
import type { SFSymbol } from "sf-symbols-typescript";

import type { IconName } from "@/components/ui";

type SfName = SFSymbol;
type MdName = AndroidSymbol;

export interface TabDef {
  name: "index" | "explore" | "create" | "messages" | "profile";
  title: string;
  sf: { default: SfName; selected: SfName };
  md: MdName;
  web: { default: IconName; selected: IconName };
}

export const TABS: readonly TabDef[] = [
  { name: "index", title: "Home", sf: { default: "house", selected: "house.fill" }, md: "home", web: { default: "home-outline", selected: "home" } },
  { name: "explore", title: "Explore", sf: { default: "safari", selected: "safari.fill" }, md: "explore", web: { default: "compass-outline", selected: "compass" } },
  { name: "create", title: "Create", sf: { default: "plus.circle", selected: "plus.circle.fill" }, md: "add_circle", web: { default: "add-circle-outline", selected: "add-circle" } },
  {
    name: "messages",
    title: "Messages",
    sf: { default: "bubble.left.and.bubble.right", selected: "bubble.left.and.bubble.right.fill" },
    md: "chat",
    web: { default: "chatbubbles-outline", selected: "chatbubbles" },
  },
  { name: "profile", title: "Profile", sf: { default: "person.crop.circle", selected: "person.crop.circle.fill" }, md: "account_circle", web: { default: "person-circle-outline", selected: "person-circle" } },
];
