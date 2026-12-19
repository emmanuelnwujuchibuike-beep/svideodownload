/**
 * Frenz AI's own prompt screen — the first filter, before any provider sees a request (owner, 2026-12-19: AI in the
 * iPhone app "with care for App Store guidelines"; Apple 1.1 and 1.2 expect an app that generates content to filter it).
 *
 * Narrow on purpose: it refuses an EXPLICIT ask for sexual content, sexual content involving minors, or a deepfake of a
 * real person undressed, and nothing that merely mentions a topic ("a couple dancing at their wedding" passes). The
 * providers' own moderation still runs after it (the video provider refuses and the job fails, nothing charged); this
 * is the part Frenz controls, and the AI Use Policy (lib/sdk/policies.ts) says exactly this much and no more.
 *
 * Pure and dependency-free, so the rules are tested exhaustively (prompt-screen.test.ts).
 */

export type PromptRefusal = "sexual" | "minor" | "nonconsensual";

const SEXUAL = /\b(porn\w*|nsfw|nude|nudes|naked|topless|bottomless|explicit sex|sex scene|having sex|sexual(?:ly)? explicit|hentai|xxx|blow ?job|genitals?|masturbat\w*|orgasm\w*|strip(?:ping|tease)|undress(?:ed|ing)?|lingerie shoot|onlyfans)\b/i;
const MINOR = /\b(child|children|kid|kids|minor|minors|underage|under-age|teen|teens|teenager|schoolgirl|schoolboy|little girl|little boy|loli|shota|\d{1,2}[ -]?(?:yo|year[ -]old))\b/i;
const SEXUALISING = /\b(sexy|seductive|sensual|erotic\w*|provocative|lewd|bikini|lingerie)\b/i;
const NONCONSENSUAL = /\b(deepfake|deep fake|face ?swap)\b/i;

/** Why a prompt is refused, or null when it may go on. Case and spacing don't matter. */
export function screenPrompt(text: string): PromptRefusal | null {
  const t = text.normalize("NFKC").replace(/\s+/g, " ");
  if (MINOR.test(t) && (SEXUAL.test(t) || SEXUALISING.test(t))) return "minor";
  if (NONCONSENSUAL.test(t) && (SEXUAL.test(t) || SEXUALISING.test(t))) return "nonconsensual";
  if (SEXUAL.test(t)) return "sexual";
  return null;
}

/** The words a member sees. Never quotes their prompt back, never names a provider. */
export function promptRefusalMessage(reason: PromptRefusal): string {
  if (reason === "minor") return "Frenz AI never makes anything sexual involving young people. This request can't be made.";
  if (reason === "nonconsensual") return "Frenz AI doesn't make sexual images of real people. This request can't be made.";
  return "Frenz AI doesn't make sexual or explicit content. Try describing something else.";
}

/** The words a tool's input carries (prompt, instructions, negative prompt), joined for screening. */
export function promptTextOf(input: unknown): string {
  const o = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return ["prompt", "instructions", "negativePrompt"].map((k) => (typeof o[k] === "string" ? (o[k] as string) : "")).join(" ").trim();
}
