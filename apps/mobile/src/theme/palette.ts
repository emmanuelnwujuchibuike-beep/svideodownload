/**
 * The Frenz native palette, derived from the website's token registry.
 *
 * Colours are NOT copied: they are read from lib/platform/design-tokens.ts (the
 * one authority that also generates the website's CSS), so a token change there
 * reaches the app on the next build. Tokens are HSL channels ("210 100% 45%");
 * React Native accepts `hsl(210, 100%, 45%)` strings directly.
 */
import { BRAND_TOKENS, COLOR_TOKENS, FRENZ_TOKENS, SCALAR_TOKENS, type ColorToken } from "@frenzsave/design-tokens";

export type Scheme = "light" | "dark";

/** "210 100% 45%" → "hsl(210, 100%, 45%)". Throws on a malformed token so a bad registry edit fails loudly. */
export function hslFromChannels(channels: string): string {
  const parts = channels.trim().split(/\s+/);
  if (parts.length !== 3 || !/^\d+(\.\d+)?$/.test(parts[0] ?? "") || !parts.slice(1).every((p) => /^\d+(\.\d+)?%$/.test(p))) {
    throw new Error(`Malformed colour token: "${channels}"`);
  }
  return `hsl(${parts[0]}, ${parts[1]}, ${parts[2]})`;
}

/** Same colour with an alpha, for hairlines and pressed states. */
export function hslaFromChannels(channels: string, alpha: number): string {
  const hsl = hslFromChannels(channels);
  return hsl.replace(/^hsl\(/, "hsla(").replace(/\)$/, `, ${alpha})`);
}

const ALL: ColorToken[] = [...COLOR_TOKENS, ...BRAND_TOKENS, ...FRENZ_TOKENS];

function token(name: string): ColorToken {
  const found = ALL.find((t) => t.name === name);
  if (!found) throw new Error(`Unknown design token: ${name}`);
  return found;
}

function pick(name: string, scheme: Scheme): string {
  return hslFromChannels(token(name)[scheme]);
}

export interface Colors {
  /** Screen ground (the website's `frenz-page`: pure white in light). */
  background: string;
  /** Raised surfaces (sheets, cards when a card is truly needed). */
  surface: string;
  /** Light fill for inputs, search bars and segmented controls. */
  fill: string;
  text: string;
  textSecondary: string;
  border: string;
  brand: string;
  brandForeground: string;
  accent: string;
  gradient: [string, string, string];
  danger: string;
  /** Tab bar inactive icons/labels. */
  tabInactive: string;
}

export function colorsFor(scheme: Scheme): Colors {
  return {
    background: pick("frenz-page", scheme),
    surface: pick("frenz-card", scheme),
    fill: pick("frenz-fill", scheme),
    text: pick("frenz-ink", scheme),
    textSecondary: pick("frenz-muted", scheme),
    border: pick("frenz-line", scheme),
    brand: pick("frenz-blue", scheme),
    brandForeground: pick("primary-foreground", scheme),
    accent: pick("frenz-violet", scheme),
    gradient: [pick("frenz-blue", scheme), pick("frenz-violet", scheme), pick("frenz-magenta", scheme)],
    // The registry has no destructive token yet; this is the only native-only colour (see AGENTS.md → Gap ledger).
    danger: scheme === "light" ? "hsl(0, 72%, 45%)" : "hsl(0, 85%, 66%)",
    tabInactive: pick("frenz-muted", scheme),
  };
}

/** The website's --radius (0.875rem = 14 px at the default 16 px root). */
export function baseRadius(): number {
  const raw = SCALAR_TOKENS.find((t) => t.name === "radius")?.value ?? "0.875rem";
  const rem = Number.parseFloat(raw);
  return Number.isFinite(rem) ? Math.round(rem * 16) : 14;
}
