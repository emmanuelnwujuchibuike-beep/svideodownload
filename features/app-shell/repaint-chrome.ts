/*
  🔴 THE FLOATING HEADER COMES BACK AFTER REELS (owner, 2026-11-01: "when I enter reels and come out, the buttons at the
  top nav disappear leaving just the blur").

  The Feed's header is a `position: fixed`, see-through bar of glass circles with no compositing layer of its own; the
  tab strip under it has one (its backdrop blur). Reels locks the page (body overflow-y: hidden) while it is open, and
  on iOS WebKit, unlocking it can leave a fixed element that has no layer unpainted until something repaints it — the
  circles vanish, the blurred strip stays. One frame on its own layer (translateZ(0)) makes WebKit paint it again; the
  style is removed at once, so nothing lasting changes (a permanent transform would make the bell panel's full-screen
  tap-to-close layer the header's size).
*/
export function repaintFixedChrome(): void {
  if (typeof document === "undefined") return;
  requestAnimationFrame(() => {
    const bars = document.querySelectorAll<HTMLElement>("[data-app-topbar]");
    for (const el of bars) el.style.transform = "translateZ(0)";
    requestAnimationFrame(() => {
      for (const el of bars) el.style.transform = "";
    });
  });
}
