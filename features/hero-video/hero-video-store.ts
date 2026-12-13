/**
 * The link between the hero video (drawn in the page's background layer — hero-video-show.tsx) and what drives it from
 * the page: the control pill (hero-video-controls.tsx) and the swipe surface (hero-swipe.tsx). Owner's design,
 * 2026-12-04: the video fills the top of the page behind the header and the words; ONE pill under the header carries the
 * slide dots, the speaker and "Hide Text", and a visitor can slide the videos by hand. The background layer takes no
 * pointer, so the controls cannot live inside it; they meet here.
 *
 * Hide Text is NOT stored here: it is the <html data-hero-text="hidden"> attribute the pill sets and globals.css follows
 * — it never touches the video, so hiding the words can never mute, pause or restart it.
 */

export interface HeroVideoState {
  /** A video plays here (not Reduce Motion / Data Saver / a slow or tired device, not every video broken). */
  available: boolean;
  /** The visitor turned the sound on (off on every page load). */
  sound: boolean;
  /** A short message for a refused unmute ("" = none). */
  note: string;
  /** How many videos take turns (the dots), and which is on screen. */
  count: number;
  index: number;
  /** The slide on screen is a picture, not a video: no speaker, no Hide Text, no "Made with Frenz AI" emblem on it
   *  (owner, 2026-12-13: those belong to the video hero only). */
  picture: boolean;
  /** The visitor tapped the hero to pause it (kept on the device — hero-video-engine.ts PAUSED_KEY). */
  paused: boolean;
}

export interface HeroVideoActions {
  toggleSound(): void;
  /** A finger is moving: `dx` px from where it started (negative = towards the left). */
  drag(dx: number): void;
  /** The finger let go: the slide completes or springs back. `vx` in px/ms. */
  release(dx: number, vx: number): void;
  /** A dot: slide to video `i`. */
  goTo(i: number): void;
  /** A tap on the hero: pause it (kept until they tap play or clear the site's data), or play it again. */
  togglePause(): void;
}

const INITIAL: HeroVideoState = { available: false, sound: false, note: "", count: 0, index: 0, picture: false, paused: false };
let state: HeroVideoState = INITIAL;
const listeners = new Set<() => void>();
let actions: HeroVideoActions | null = null;

export const heroVideoStore = {
  get: (): HeroVideoState => state,
  /** The server render: no speaker and no dots until the player says a video plays. */
  getServer: (): HeroVideoState => INITIAL,
  set(next: Partial<HeroVideoState>) {
    state = { ...state, ...next };
    for (const l of listeners) l();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  /** The player hands over what the page may ask of it; null when it unmounts. */
  register(a: HeroVideoActions | null) {
    actions = a;
  },
  toggleSound: () => actions?.toggleSound(),
  drag: (dx: number) => actions?.drag(dx),
  release: (dx: number, vx: number) => actions?.release(dx, vx),
  goTo: (i: number) => actions?.goTo(i),
  togglePause: () => actions?.togglePause(),
};
