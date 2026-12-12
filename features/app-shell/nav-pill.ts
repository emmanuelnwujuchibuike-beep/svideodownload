/**
 * The bottom nav's liquid pill (owner 2026-12-11, design "BOTTOM NAV UPGRADE"): ONE shared pill behind the active tab
 * that moves on a SPRING (stiffness 260, damping 22, mass 1) — it overshoots a little and settles, like iOS 26 tab bars —
 * and stretches along its travel while it moves (scaleX up to 1.12, scaleY down to 0.96, from its speed). It follows the
 * live size of the active button every frame, so it grows with the label as the label slides open.
 *
 * 🔴 NOT ON A COLD ENTRY: mobile-nav.tsx imports this when the browser is idle after load. Until then the pill moves on
 * the CSS spring curve (globals.css .fz-nav-pill) — the same place, just without the stretch.
 * 🔴 NOTHING AT REST: the frame loop runs only while the pill is moving and stops the frame it settles.
 * Reduced motion: the pill jumps, no spring, no stretch.
 */
const STIFF = 260;
const DAMP = 22;

export interface NavPill {
  /** The active tab may have changed (a tap, a route change): spring to it. */
  update: () => void;
  detach: () => void;
}

/** The visible element marked current (a duplicate tab hidden by CSS while sign-in is pending has no width). */
function activeIn(nav: HTMLElement): HTMLElement | null {
  for (const el of nav.querySelectorAll<HTMLElement>('[aria-current="page"]')) if (el.offsetWidth > 0) return el;
  return null;
}

export function attachNavPill(nav: HTMLElement, pill: HTMLElement): NavPill {
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let x = 0;
  let w = 0;
  let vx = 0;
  let vw = 0;
  let raf = 0;
  let last = 0;
  let placed = false;

  const target = () => {
    const el = activeIn(nav);
    return el ? { x: el.offsetLeft, w: el.offsetWidth } : null;
  };
  const paint = (stretch: boolean) => {
    const speed = stretch ? Math.min(Math.abs(vx) / 1800, 1) : 0;
    pill.style.width = `${w}px`;
    pill.style.transform = `translateX(${x}px) scale(${1 + speed * 0.12}, ${1 - speed * 0.04})`;
  };
  const jump = () => {
    const t = target();
    if (!t) return;
    x = t.x;
    w = t.w;
    vx = vw = 0;
    placed = true;
    paint(false);
  };
  const step = (now: number) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    const t = target();
    if (!t) {
      raf = 0;
      return;
    }
    vx += ((t.x - x) * STIFF - vx * DAMP) * dt;
    x += vx * dt;
    vw += ((t.w - w) * STIFF - vw * DAMP) * dt;
    w += vw * dt;
    paint(true);
    if (Math.abs(t.x - x) < 0.3 && Math.abs(vx) < 4 && Math.abs(t.w - w) < 0.3 && Math.abs(vw) < 4) {
      jump();
      raf = 0;
      return;
    }
    raf = requestAnimationFrame(step);
  };
  const update = () => {
    if (!target()) return; // no tab is current (another page): the pill hides itself (data-off)
    if (reduce || !placed) return jump();
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(step);
    }
  };

  // from here the spring owns the pill: no CSS transition on its place or size (colour / ring still fade in CSS)
  pill.style.transition = "background-color 0.3s ease, box-shadow 0.3s ease, opacity 0.2s ease";
  jump();
  // the label sliding open changes the active button's width: follow it
  const ro = new ResizeObserver(() => update());
  for (const el of nav.children) ro.observe(el);
  const onResize = () => jump();
  window.addEventListener("resize", onResize);

  return {
    update,
    detach: () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      pill.style.transition = "";
    },
  };
}
