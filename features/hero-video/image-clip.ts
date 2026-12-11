/**
 * A PICTURE SLIDE THAT BEHAVES LIKE A VIDEO (owner, 2026-12-11: "make the hero to be able to use image as well, to make
 * 4 slides, two for image, two for videos").
 *
 * The hero engine (hero-video-engine.ts) runs its turns, swipe, tap-to-pause, scroll pause and pool on <video> elements.
 * Rather than a second engine, a picture slide is an <img> that answers the same few calls a video does: play() starts
 * its clock, pause() stops it, `currentTime = 0` starts it over, and when its time is up it fires "ended" — so the next
 * slide takes its turn exactly as after a video. "timeupdate" ticks (so the next slide's file is fetched in time),
 * "canplay" fires once the picture has loaded. It has no sound and drops no frames: the engine's sound and quality code
 * finds nothing to do on it. A clock, not an animation — nothing runs while it is paused or off screen.
 */

const TICK_MS = 500;

export function makeImageClip(holdSeconds: number): HTMLVideoElement {
  const img = document.createElement("img");
  img.decoding = "async";
  img.alt = "";
  img.draggable = false;
  const holdMs = Math.max(1000, holdSeconds * 1000);
  let paused = true;
  let elapsed = 0; // ms shown so far, while paused
  let startedAt = 0;
  let endTimer = 0;
  let tick = 0;

  const now = () => performance.now();
  const shown = () => (paused ? elapsed : elapsed + (now() - startedAt));
  const fire = (type: string) => img.dispatchEvent(new Event(type));
  const stopClock = () => {
    window.clearTimeout(endTimer);
    window.clearInterval(tick);
  };
  const startClock = () => {
    stopClock();
    startedAt = now();
    endTimer = window.setTimeout(
      () => {
        elapsed = holdMs;
        paused = true;
        stopClock();
        fire("timeupdate");
        fire("ended");
      },
      Math.max(0, holdMs - elapsed),
    );
    tick = window.setInterval(() => fire("timeupdate"), TICK_MS);
    fire("timeupdate");
  };

  img.addEventListener("load", () => fire("canplay"));

  Object.defineProperties(img, {
    paused: { get: () => paused, configurable: true },
    ended: { get: () => shown() >= holdMs, configurable: true },
    duration: { get: () => holdMs / 1000, configurable: true },
    readyState: {
      get: () => (img.complete && img.naturalWidth > 0 ? 4 : 0),
      configurable: true,
    },
    currentTime: {
      get: () => Math.min(holdMs, shown()) / 1000,
      set: (t: number) => {
        elapsed = Math.max(0, Math.min(holdMs, (Number(t) || 0) * 1000));
        if (!paused) startClock();
      },
      configurable: true,
    },
    play: {
      value: () => {
        if (paused) {
          if (elapsed >= holdMs) elapsed = 0;
          paused = false;
          startClock();
          fire("playing");
        }
        return Promise.resolve();
      },
      configurable: true,
    },
    pause: {
      value: () => {
        if (paused) return;
        elapsed = shown();
        paused = true;
        stopClock();
      },
      configurable: true,
    },
    // a <video>'s load() re-reads its src; a picture has nothing to do
    load: { value: () => undefined, configurable: true },
  });
  return img as unknown as HTMLVideoElement;
}
