/**
 * The website's typefaces (app/layout.tsx), bundled with the app:
 *   Bricolage Grotesque 800 — display headlines (the website's H1)
 *   Sora                    — headings
 *   Hanken Grotesk          — body and UI text
 * Each weight is its own family name, because React Native can't synthesise
 * weights for custom fonts reliably (Android ignores fontWeight on them).
 */
import { BricolageGrotesque_800ExtraBold } from "@expo-google-fonts/bricolage-grotesque/800ExtraBold";
import { HankenGrotesk_400Regular } from "@expo-google-fonts/hanken-grotesk/400Regular";
import { HankenGrotesk_500Medium } from "@expo-google-fonts/hanken-grotesk/500Medium";
import { HankenGrotesk_600SemiBold } from "@expo-google-fonts/hanken-grotesk/600SemiBold";
import { HankenGrotesk_700Bold } from "@expo-google-fonts/hanken-grotesk/700Bold";
import { Sora_600SemiBold } from "@expo-google-fonts/sora/600SemiBold";
import { Sora_700Bold } from "@expo-google-fonts/sora/700Bold";

export const FONT_ASSETS = {
  BricolageGrotesque_800ExtraBold,
  Sora_600SemiBold,
  Sora_700Bold,
  HankenGrotesk_400Regular,
  HankenGrotesk_500Medium,
  HankenGrotesk_600SemiBold,
  HankenGrotesk_700Bold,
};

export const fonts = {
  display: "BricolageGrotesque_800ExtraBold",
  heading: "Sora_600SemiBold",
  headingBold: "Sora_700Bold",
  body: "HankenGrotesk_400Regular",
  bodyMedium: "HankenGrotesk_500Medium",
  bodySemiBold: "HankenGrotesk_600SemiBold",
  bodyBold: "HankenGrotesk_700Bold",
} as const satisfies Record<string, keyof typeof FONT_ASSETS>;
