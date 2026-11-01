/*
  WARM THE NEXT CLIP WHILE THIS ONE PLAYS (owner, 2026-11-01: "it should warm up the next as the first is playing … if it
  has already warm up before sliding it shouldn't have to load when entering the next").

  `preload="auto"` alone is a hint — iOS Safari fetches little more than the header until play() is called. So a warm-up
  is a short MUTED play that stops on the first decoded frame: the browser has started the clip's buffer and has a frame
  ready to paint, and the element rests paused at the start. Once per element, never claims the page's player
  (lib/media/video-coordinator.ts), and capped in time so a slow network never leaves a hidden clip running.
*/

/** How long a warm-up may run before it is stopped regardless. */
const WARM_CAP_MS = 4000;

const warmed = new WeakSet<HTMLVideoElement>();
/** A warm-up still running, so a clip that becomes the one on screen is never paused by it. */
const running = new WeakMap<HTMLVideoElement, () => void>();

/** Ends a running warm-up WITHOUT pausing — the caller is about to play this clip for real. */
export function cancelWarm(v: HTMLVideoElement): void {
  running.get(v)?.();
}

/** A warm-up is playing this element right now — an off-screen pause must leave it to finish. */
export function isWarming(v: HTMLVideoElement): boolean {
  return running.has(v);
}

export function warmVideo(v: HTMLVideoElement): void {
  if (warmed.has(v)) return;
  warmed.add(v);
  v.muted = true;
  v.defaultMuted = true;
  v.setAttribute("muted", "");
  v.setAttribute("playsinline", "");
  v.preload = "auto";
  if (v.readyState >= 3 || !v.paused) return;
  let done = false;
  const end = () => {
    done = true;
    running.delete(v);
    window.clearTimeout(cap);
    v.removeEventListener("playing", stop);
  };
  const stop = () => {
    if (done) return;
    end();
    v.pause();
    try {
      v.currentTime = 0;
    } catch {
      /* not seekable yet — it rests where it stopped, a frame in */
    }
  };
  const cap = window.setTimeout(stop, WARM_CAP_MS);
  running.set(v, () => !done && end());
  v.addEventListener("playing", stop);
  void v.play().catch(stop);
}
