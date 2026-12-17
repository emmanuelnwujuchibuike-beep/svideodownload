import { Platform, type TextStyle, type ViewStyle } from "react-native";

import { baseRadius, colorsFor, type Colors, type Scheme } from "./palette";

/**
 * Native scales. The website's registry holds colours, radius and motion only;
 * spacing and type live in Tailwind classes there, so the app keeps its own
 * small scale here — the single place screens read sizes from.
 */
export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

const r = baseRadius();
export const radius = { sm: Math.round(r / 2), md: r, lg: r + 6, pill: 999 } as const;

export const typography = {
  largeTitle: { fontSize: 30, lineHeight: 36, fontWeight: "700", letterSpacing: -0.4 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.2 },
  heading: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  body: { fontSize: 16, lineHeight: 22, fontWeight: "400" },
  callout: { fontSize: 15, lineHeight: 20, fontWeight: "400" },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  label: { fontSize: 11, lineHeight: 14, fontWeight: "600" },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof typography;

function shadowsFor(scheme: Scheme): { card: ViewStyle; floating: ViewStyle } {
  // Dark surfaces separate by tone, not shadow.
  if (scheme === "dark") return { card: {}, floating: {} };
  const ink = colorsFor("light").text;
  return {
    card: Platform.select<ViewStyle>({
      ios: { shadowColor: ink, shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
      default: { elevation: 1 },
    }),
    floating: Platform.select<ViewStyle>({
      ios: { shadowColor: ink, shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } },
      default: { elevation: 4 },
    }),
  };
}

export interface Theme {
  scheme: Scheme;
  colors: Colors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  shadows: ReturnType<typeof shadowsFor>;
}

export function buildTheme(scheme: Scheme): Theme {
  return { scheme, colors: colorsFor(scheme), spacing, radius, typography, shadows: shadowsFor(scheme) };
}
