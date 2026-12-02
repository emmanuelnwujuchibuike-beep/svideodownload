/**
 * The two heroes take turns — the sound wave and the robot. Owner, 2026-11-28 (then with the brick wall, which the wave
 * replaced on 2026-11-29 — still 10 s turns, a cross-fade "smoothly without much notice"): "the brick should play for
 * 10s and then the robot hero for 10s. users who entered before and saw the brick, next they enter it should be the
 * robot … it should save to the device before they go out even if is the brick thats animating before they leave, the
 * next entrance should already know it should show the robot".
 *
 *   · `frenz:hero-next` (localStorage) is the hero the NEXT entry opens with. It is written the moment a hero is shown —
 *     on arrival and at every turn — so leaving at any moment, even mid-animation, already decided the next one.
 *   · HERO_BOOT_JS runs in <head> before the first paint (app/layout.tsx) and marks <html data-hero="robot">, so the
 *     first paint already has the robot's words and ground — nothing moves when the scene arrives. No attribute = the
 *     wave (a value saved by the brick-wall version, "brick", opens with the wave too).
 *
 * Pure and tiny: the layout imports the boot string, hero-fx.tsx the rest.
 */

export type HeroKind = "wave" | "robot";
export const HERO_KEY = "frenz:hero-next";
/** Each hero's turn. */
export const HERO_TURN_MS = 10_000;
/** How long a turn's cross-fade lasts — globals.css --fz-turn: the scenes, words, header, top bar and strip all use it. */
export const HERO_FADE_MS = 1200;
/** The next hero's scene is prepared this long before its turn, so the swap never waits on a download or a compile. */
export const HERO_PREPARE_MS = 3_000;

export const otherHero = (k: HeroKind): HeroKind => (k === "wave" ? "robot" : "wave");

/**
 * Read in <head>, before anything paints: the robot entry marks <html data-hero="robot"> AND repaints the page's
 * theme-color (the browser's status-bar strip) in the robot's top colour right away — the theme-color tags come earlier
 * in <head>, and the theme class is already set by the theme's boot script (owner, 2026-11-29: "both hero's safe area
 * are different colours, even the robot hero also" — the strip was the wave's until the app's code ran). Never throws.
 */
export const HERO_BOOT_JS = `try{if(localStorage.getItem("${HERO_KEY}")==="robot"){var d=document.documentElement;d.setAttribute("data-hero","robot");d.setAttribute("data-hero-top","robot");var c=d.classList.contains("dark")?"#1d1446":"#ffffff";var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].setAttribute("content",c)}}catch(e){}`;

/** The hero this entry opened with (what the boot script decided). */
export function heroOnScreen(root: { getAttribute(n: string): string | null }): HeroKind {
  return root.getAttribute("data-hero") === "robot" ? "robot" : "wave";
}

/** Show `k` now: the attribute the words and grounds follow, and the next entry's hero saved at once. */
export function showHero(root: { setAttribute(n: string, v: string): void; removeAttribute(n: string): void }, storage: Pick<Storage, "setItem"> | null, k: HeroKind) {
  if (k === "robot") root.setAttribute("data-hero", "robot");
  else root.removeAttribute("data-hero");
  rememberNext(storage, otherHero(k));
}

/** The top colour of each hero — the browser's status-bar strip (theme-color) takes it, so the hero reaches the safe area. */
export function heroTopColour(k: HeroKind, dark: boolean): string {
  // the robot's safe area is plain white (owner, 2026-12-01) — the light blue starts just under it
  return k === "wave" ? "#140a38" : dark ? "#1d1446" : "#ffffff";
}

/** Repaint the page's theme-color for the hero on screen (the landing and /downloads declare the wave's). */
export function paintThemeColour(doc: Pick<Document, "querySelectorAll"> & { documentElement?: { setAttribute(n: string, v: string): void } }, k: HeroKind, dark: boolean) {
  const colour = heroTopColour(k, dark);
  // the colour the top bar carries for Safari's strip (globals.css, background-clip: text) flips with theme-color
  doc.documentElement?.setAttribute("data-hero-top", k);
  // edited in place, never replaced: these tags belong to the page's metadata, which the router updates and removes on
  // every navigation — a node swapped out from under it is a risk to navigation itself (2026-11-29)
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) if (m.content !== colour) m.content = colour;
}

export function rememberNext(storage: Pick<Storage, "setItem"> | null, next: HeroKind) {
  try {
    storage?.setItem(HERO_KEY, next);
  } catch {
    /* private mode / storage full: this entry still rotates, the next simply starts with the wave */
  }
}

/*
  🔴 ONLY theme-color follows a turn, ONCE, half-way through the scenes' cross-fade (owner, 2026-11-29: the painted
  header/strip and a frame-by-frame colour walk made the header, the strip and the hero change "differently"). The header
  and the strip are see-through over the hero (globals.css), so they change with it by construction; theme-color is the
  one thing the page cannot draw, and a browser that samples it late sees the new hero's colour, never an in-between one.
*/
export const THEME_AT_MS = HERO_FADE_MS / 2;
