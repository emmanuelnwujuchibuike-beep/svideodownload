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
export const HERO_BOOT_JS = `try{if(localStorage.getItem("${HERO_KEY}")==="robot"){var d=document.documentElement;d.setAttribute("data-hero","robot");var c=d.classList.contains("dark")?"#1d1446":"#ece8ff";var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].setAttribute("content",c)}}catch(e){}`;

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
  return k === "wave" ? "#140a38" : dark ? "#1d1446" : "#ece8ff";
}

/** Repaint the page's theme-color for the hero on screen (the landing and /downloads declare the wave's). */
export function paintThemeColour(doc: Pick<Document, "querySelectorAll">, k: HeroKind, dark: boolean) {
  const colour = heroTopColour(k, dark);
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
  🔴 THE TOP COLOUR STEPS WITH THE HERO, FRAME BY FRAME (owner, 2026-11-29, a screen recording: the header and the
  status-bar strip snapped to the new colour in ONE frame while the hero below took ~0.6 s to cross-fade). Safari picks
  the strip's colour from the page (the top bar / theme-color) and jumps straight to a CSS transition's END value, so a
  CSS transition can never keep it in step. So at a turn the page itself walks the top colour from the old hero's to the
  new one on the scenes' own curve (CSS ease-in-out, HERO_FADE_MS): every frame it writes --fz-top (the bar and strip
  read it) and theme-color. Whatever Safari samples, it samples an in-between colour, in step with the hero.
*/

/** CSS `ease-in-out` (cubic-bezier(.42, 0, .58, 1)) at progress x ∈ [0, 1]. */
export function easeInOut(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // solve bezier x(t) = x for t (Newton), then y(t)
  const bx = (t: number) => 3 * (1 - t) * (1 - t) * t * 0.42 + 3 * (1 - t) * t * t * 0.58 + t * t * t;
  const dx = (t: number) => 3 * (1 - t) * (1 - t) * 0.42 + 6 * (1 - t) * t * (0.58 - 0.42) + 3 * t * t * (1 - 0.58);
  let t = x;
  for (let i = 0; i < 6; i++) {
    const d = dx(t);
    if (Math.abs(d) < 1e-6) break;
    t -= (bx(t) - x) / d;
    t = Math.min(1, Math.max(0, t));
  }
  return 3 * (1 - t) * t * t + t * t * t; // y control points 0 and 1
}

/** `#rrggbb` between a and b at t ∈ [0, 1]. */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** Write one top colour everywhere the browser may take the strip's colour from. */
export function setTopColour(root: { style: { setProperty(n: string, v: string): void } }, doc: Pick<Document, "querySelectorAll">, hex: string) {
  root.style.setProperty("--fz-top", hex);
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) if (m.content !== hex) m.content = hex;
}

/** Walk the top colour from → to over `ms` on the scenes' curve. Returns a cancel. */
export function tweenTopColour(root: { style: { setProperty(n: string, v: string): void } }, doc: Pick<Document, "querySelectorAll">, from: string, to: string, ms: number): () => void {
  let raf = 0;
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / ms);
    setTopColour(root, doc, mixHex(from, to, easeInOut(p)));
    raf = p < 1 ? requestAnimationFrame(step) : 0;
  };
  raf = requestAnimationFrame(step);
  return () => {
    if (raf) cancelAnimationFrame(raf);
  };
}
