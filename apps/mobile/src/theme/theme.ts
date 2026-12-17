import { Platform, type TextStyle, type ViewStyle } from "react-native";

import { fonts } from "./fonts";
import { baseRadius, colorsFor, type Colors, type Scheme } from "./palette";

/**
 * Native scales. The website's registry holds colours, radius and motion; spacing
 * and type sizes live in its Tailwind classes, so the app keeps them here, sized
 * from the website's Frenz designs (design/*.dc.html).
 */
export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 44 } as const;

const r = baseRadius(); // 14
export const radius = { sm: 10, md: r, lg: 20, xl: 26, pill: 999 } as const;

export const typography = {
  display: { fontFamily: fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1 },
  largeTitle: { fontFamily: fonts.headingBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.7 },
  title: { fontFamily: fonts.headingBold, fontSize: 21, lineHeight: 27, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.heading, fontSize: 16, lineHeight: 21, letterSpacing: -0.2 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: fonts.bodySemiBold, fontSize: 16, lineHeight: 22 },
  callout: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18 },
  button: { fontFamily: fonts.bodyBold, fontSize: 16, lineHeight: 20 },
  label: { fontFamily: fonts.bodyBold, fontSize: 11, lineHeight: 14, letterSpacing: 0.6 },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof typography;

function shadowsFor(scheme: Scheme): { card: ViewStyle; floating: ViewStyle; glow: ViewStyle } {
  if (scheme === "dark") return { card: {}, floating: {}, glow: {} };
  const c = colorsFor("light");
  return {
    card: Platform.select<ViewStyle>({
      ios: { shadowColor: c.accent, shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
      default: { elevation: 1 },
    }),
    floating: Platform.select<ViewStyle>({
      ios: { shadowColor: c.text, shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
      default: { elevation: 4 },
    }),
    // Under gradient buttons, like the website's Download button.
    glow: Platform.select<ViewStyle>({
      ios: { shadowColor: c.accent, shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 } },
      default: { elevation: 3 },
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
