/**
 * me.frenzsave.com's one script: a post opens IN PLACE, the way Download History opens a video (owner, 2026-12-05: "how
 * the Download history play and open videos instantly"). Before this a tap went to the app, which sends a visitor who
 * is not signed in to the sign-in page (posts are app-only) — so nothing played at all.
 *
 * A tap on a tile (features/social-site/cards.tsx, `a[data-media]`) opens a full-screen black viewer and starts the
 * video in the same tap (the tap is the gesture that lets it play with sound), with its cover as the poster so the
 * first frame is already there; a photo shows full size. Back (the phone's back swipe too), the X or Escape closes it —
 * one history entry, so back never leaves the page. "Open in Frenz" goes to the post in the app. A modifier-click or a
 * tile without a playable file keeps the plain link, and a file that will not play falls back to the app.
 *
 * Plain DOM, inline styles (no class the site's stylesheet would have to carry), ~2 KB. Icons are lucide's own paths.
 */
function player() {
  let open: null | { el: HTMLElement; video: HTMLVideoElement | null } = null;
  const X = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  function close() {
    if (!open) return;
    if (open.video) {
      open.video.pause();
      open.video.removeAttribute("src");
      open.video.load();
    }
    open.el.remove();
    document.documentElement.style.overflow = "";
    open = null;
  }
  function show(a: HTMLAnchorElement) {
    const media = a.getAttribute("data-media")!;
    const kind = a.getAttribute("data-kind");
    const poster = a.getAttribute("data-poster");
    const app = a.getAttribute("data-app") || a.href;
    const el = document.createElement("div");
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", a.getAttribute("aria-label") || "Post");
    el.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:#000;display:flex;align-items:center;justify-content:center";
    let video: HTMLVideoElement | null = null;
    let body: HTMLElement;
    if (kind === "video") {
      video = document.createElement("video");
      video.src = media;
      if (poster) video.poster = poster;
      video.controls = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.loop = true;
      video.preload = "auto";
      video.onerror = function () {
        location.href = app;
      };
      body = video;
    } else {
      const img = document.createElement("img");
      img.src = media;
      img.alt = a.getAttribute("aria-label") || "";
      body = img;
    }
    body.style.cssText = "max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;background:#000";
    const bar = document.createElement("div");
    bar.style.cssText = "position:absolute;left:0;right:0;top:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(env(safe-area-inset-top) + 10px) 12px 10px;background:linear-gradient(#0009,#0000)";
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.innerHTML = X;
    x.style.cssText = "display:flex;align-items:center;justify-content:center;width:44px;height:44px;border:0;border-radius:999px;background:#ffffff26;color:#fff;cursor:pointer";
    x.onclick = function () {
      history.back();
    };
    const go = document.createElement("a");
    go.href = app;
    go.textContent = "Open in Frenz";
    go.style.cssText = "display:inline-flex;align-items:center;min-height:40px;padding:0 16px;border-radius:999px;background:#fff;color:#000;font:600 14px/1 system-ui,sans-serif;text-decoration:none";
    bar.appendChild(x);
    bar.appendChild(go);
    el.appendChild(body);
    el.appendChild(bar);
    document.body.appendChild(el);
    document.documentElement.style.overflow = "hidden";
    open = { el: el, video: video };
    history.pushState({ frenzPlayer: 1 }, "");
    if (video) {
      // in the tap itself: the gesture that lets a video start with its sound
      const started = video.play();
      if (started && started.catch)
        started.catch(function () {
          video!.muted = true;
          video!.play().catch(function () {});
        });
    }
    x.focus();
  }
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest && ((e.target as Element).closest("a[data-media]") as HTMLAnchorElement | null);
    if (!a) return;
    e.preventDefault();
    show(a);
  });
  addEventListener("popstate", close);
  addEventListener("keydown", function (e: KeyboardEvent) {
    if (e.key === "Escape" && open) history.back();
  });
}

export const PLAYER_SCRIPT = `(${player.toString()})();`;
