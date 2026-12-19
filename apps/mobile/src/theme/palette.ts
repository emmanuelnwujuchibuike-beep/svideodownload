/**
 * The Frenz native palette, derived from the website's token registry.
 *
 * Colours are NOT copied: they are read from lib/platform/design-tokens.ts (the
 * one authority that also generates the website's CSS), so a token change there
 * reaches the app on the next build. Tokens are HSL channels ("210 100% 45%");
 * React Native accepts `hsl(210, 100%, 45%)` strings directly.
 */
import {
  BRAND_TOKENS,
  COLOR_TOKENS,
  FRENZ_TOKENS,
  SCALAR_TOKENS,
  type ColorToken,
} from "@frenzsave/design-tokens";

export type Scheme = "light" | "dark";

/** "210 100% 45%" → "hsl(210, 100%, 45%)". Throws on a malformed token so a bad registry edit fails loudly. */
export function hslFromChannels(channels: string): string {
  const parts = channels.trim().split(/\s+/);
  if (
    parts.length !== 3 ||
    !/^\d+(\.\d+)?$/.test(parts[0] ?? "") ||
    !parts.slice(1).every((p) => /^\d+(\.\d+)?%$/.test(p))
  ) {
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

/** A token's own hue at another saturation and lightness — deeper shades of a brand colour, never a copied value. */
function shade(name: string, scheme: Scheme, saturation: number, lightness: number): string {
  const hue = token(name)[scheme].trim().split(/\s+/)[0];
  return hslFromChannels(`${hue} ${saturation}% ${lightness}%`);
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
  /** Blue → violet → magenta: the brand gradient. */
  gradient: [string, string, string];
  /** Blue → violet: primary buttons (the website's Download button). */
  gradientButton: [string, string];
  /** Violet → magenta and blue → violet: feature tiles. */
  gradientTileA: [string, string];
  gradientTileB: [string, string];
  /** The profile band's tint (violet left, magenta right), faded into the page. */
  bandTint: [string, string, string];
  /** Soft violet fill behind icon chips and badges, and its ink. */
  accentSoft: string;
  accentInk: string;
  /** Text and icons on gradients. */
  onGradient: string;
  onGradientMuted: string;
  /** White washes on gradients (discs, icon wells, badges). */
  onGradientSoft: string;
  onGradientFaint: string;
  /** The chat's silver ground and the sent bubble's gradient (design/Chat.dc.html). */
  chatGround: string;
  bubbleMine: [string, string];
  bubbleTheirs: string;
  /** A chat theme's wash over the chat ground (the website's THEME_WASH_CLASS), and its swatch. */
  chatWash: Record<"blue" | "purple" | "pink" | "midnight" | "mono", string>;
  chatSwatch: Record<"blue" | "purple" | "pink" | "midnight" | "mono", string>;
  /** The page colour at 0 alpha — fades end in the page's own hue, never grey. */
  transparent: string;
  /** Over photos and video, the same in light and dark: ink, and white on it, a scrim and dark glass. */
  mediaInk: string;
  onMedia: string;
  onMediaMuted: string;
  mediaScrim: string;
  mediaScrimSoft: string;
  mediaGlass: string;
  mediaGlassBorder: string;
  /** The accent over photos and video (a headline's accent line): the light violet, the same in light and dark. */
  mediaAccent: string;
  /** A chat's top bar over its wallpaper: the page colour, see-through, frosted behind (WhatsApp-like, owner 2026-12-19). */
  chatBarFrost: string;
  /** Create's Frenz AI panel (owner design, 2026-12-19): a deep violet panel, a deeper well, and the ink on white over it. */
  aiPanel: string;
  aiWell: string;
  aiInk: string;
  /** Paid seals (the website's --gold): the Business diamond and the AI Max sparkle. */
  gold: string;
  danger: string;
  /** Tab bar inactive icons/labels. */
  tabInactive: string;
}

export function colorsFor(scheme: Scheme): Colors {
  return {
    // owner 2026-12-18: every page sits on a very light silver (was lilac), almost white; cards and controls stay white or glass
    background: pick("frenz-app-ground", scheme),
    surface: pick("frenz-card", scheme),
    fill: pick("frenz-fill", scheme),
    text: pick("frenz-ink", scheme),
    textSecondary: pick("frenz-muted", scheme),
    border: pick("frenz-line", scheme),
    brand: pick("frenz-blue", scheme),
    brandForeground: pick("primary-foreground", scheme),
    accent: pick("frenz-violet", scheme),
    gradient: [
      pick("frenz-blue", scheme),
      pick("frenz-violet", scheme),
      pick("frenz-magenta", scheme),
    ],
    // owner 2026-12-18: white, glass, black and a touch of purple — the main buttons are solid violet, not a blue gradient
    gradientButton: [pick("frenz-violet", scheme), pick("frenz-violet", scheme)],
    gradientTileA: [
      pick("frenz-violet", scheme),
      pick("frenz-magenta", scheme),
    ],
    gradientTileB: [pick("frenz-blue", scheme), pick("frenz-violet", scheme)],
    // owner 2026-12-18: calmer — no bright white streak through the middle (it read as glass), lower strength
    bandTint: [
      hslaFromChannels(token("frenz-violet")[scheme], scheme === "light" ? 0.13 : 0.16),
      hslaFromChannels(token("frenz-violet")[scheme], scheme === "light" ? 0.09 : 0.12),
      hslaFromChannels(token("frenz-magenta")[scheme], scheme === "light" ? 0.1 : 0.1),
    ],
    accentSoft: hslaFromChannels(
      token("frenz-violet")[scheme],
      scheme === "light" ? 0.1 : 0.2,
    ),
    accentInk: pick(
      scheme === "light" ? "frenz-violet" : "brand-purple-accent",
      scheme,
    ),
    onGradient: pick("primary-foreground", scheme),
    onGradientMuted: hslaFromChannels(
      token("primary-foreground")[scheme],
      0.82,
    ),
    onGradientSoft: hslaFromChannels(token("primary-foreground")[scheme], 0.2),
    onGradientFaint: hslaFromChannels(token("primary-foreground")[scheme], 0.1),
    transparent: hslaFromChannels(token("frenz-app-ground")[scheme], 0),
    mediaInk: hslFromChannels(token("frenz-ink").light),
    onMedia: hslFromChannels(token("frenz-ink").dark),
    onMediaMuted: hslaFromChannels(token("frenz-ink").dark, 0.85),
    mediaScrim: hslaFromChannels(token("frenz-ink").light, 0.65),
    mediaScrimSoft: hslaFromChannels(token("frenz-ink").light, 0.45),
    mediaGlass: hslaFromChannels(token("frenz-ink").light, 0.55),
    mediaGlassBorder: hslaFromChannels(token("frenz-ink").dark, 0.14),
    mediaAccent: pick("brand-purple-accent", "dark"),
    chatBarFrost: hslaFromChannels(token("frenz-app-ground")[scheme], scheme === "light" ? 0.55 : 0.5),
    chatGround: pick("frenz-app-ground", scheme),
    bubbleMine: [pick("frenz-violet", scheme), pick("frenz-violet", scheme)],
    bubbleTheirs: pick(scheme === "light" ? "frenz-card" : "secondary", scheme),
    chatWash: {
      blue: hslaFromChannels(token("frenz-blue")[scheme], scheme === "light" ? 0.12 : 0.14),
      purple: hslaFromChannels(token("frenz-violet")[scheme], scheme === "light" ? 0.12 : 0.14),
      pink: hslaFromChannels(token("frenz-magenta")[scheme], scheme === "light" ? 0.12 : 0.14),
      midnight: hslaFromChannels(token("frenz-violet")[scheme], scheme === "light" ? 0.08 : 0.12),
      mono: hslaFromChannels(token("frenz-ink")[scheme], 0.05),
    },
    chatSwatch: {
      blue: pick("frenz-blue", scheme),
      purple: pick("frenz-violet", scheme),
      pink: pick("frenz-magenta", scheme),
      midnight: hslFromChannels(token("frenz-ink").light),
      mono: pick("frenz-muted", scheme),
    },
    aiPanel: shade("frenz-violet", scheme, 64, scheme === "light" ? 46 : 42),
    aiWell: shade("frenz-violet", scheme, 73, scheme === "light" ? 36 : 31),
    aiInk: shade("frenz-violet", scheme, 69, 39),
    gold: pick("gold", scheme),
    // The registry has no destructive token yet; this is the only native-only colour (see AGENTS.md → Gap ledger).
    danger: scheme === "light" ? "hsl(0, 72%, 45%)" : "hsl(0, 85%, 66%)",
    tabInactive: pick("frenz-muted", scheme),
  };
}

/** The website's --radius (0.875rem = 14 px at the default 16 px root). */
export function baseRadius(): number {
  const raw =
    SCALAR_TOKENS.find((t) => t.name === "radius")?.value ?? "0.875rem";
  const rem = Number.parseFloat(raw);
  return Number.isFinite(rem) ? Math.round(rem * 16) : 14;
}
