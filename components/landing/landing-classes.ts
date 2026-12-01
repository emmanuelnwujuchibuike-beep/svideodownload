/* The landing's Frenz class strings, shared by its React sections (landing-ui.tsx), its deferred markup
   (lib/landing/deferred-sections.ts) and every marketing page that wears the new landing design
   (design/frenz-landing.html: ink buttons, neumorphic cards). */

/** A white card on the white page (the shared Card's look, as a class for links and lists). */
export const LANDING_CARD = "fz-glass rounded-[22px]";

/** The 40 px violet icon tile every Frenz row leads with. */
export const ICON_TILE = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-frenz-violet/10 text-frenz-violet";

/** The ink fill and shadow of every main button (Download, Install, Add friends) — inverts in dark. */
export const INK = "bg-frenz-ink text-frenz-page shadow-[0_14px_28px_-14px_rgb(18_17_26/0.6)]";

/** The primary action: ink, like the Download button. */
export const PRIMARY_ACTION = `inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl ${INK} px-5 font-heading text-[15px] font-bold no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2 data-[pending]:opacity-80`;

/* 2026-12-01 (owner): "make same UI, interface, card and buttons … let it be in shared" — the light glass of the landing's
   cubes (globals.css .fz-glass / .fz-glass-well): a translucent white, a lilac hairline, a lilac-tinted lift, no backdrop
   blur, no animation. The three skins keep their names, so every page that wears them changes together. */

/** A raised card on the page — light glass. */
export const NEU_RAISED = "fz-glass";

/** An inset well inside a raised card — a flat pale lilac with a hairline. */
export const NEU_WELL = "fz-glass-well";

/** A small raised chip (icon tiles, secondary buttons) — the same glass. */
export const NEU_CHIP = "fz-glass";

/** A secondary action: a raised chip with violet text (Open Creator Lounge). */
export const SECONDARY_ACTION = `inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl ${NEU_CHIP} px-5 font-heading text-[15px] font-bold text-frenz-violet no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2`;
