"use client";

/**
 * A capture of the chat screen's real layout, for the owner to screenshot WHEN the header is under the clock (owner,
 * 2026-11-05: "why is it that difficult to make the chat header not cross the safe area"). It changes nothing on screen
 * — the earlier attempt corrected the header and measured it mid-animation, which made things worse. Triggered by
 * three quick taps on the header's name area, only on a device that has opened the admin dashboard.
 */
export const ADMIN_DIAG_KEY = "frenz-admin-diag";

export function isAdminDevice(): boolean {
  try {
    return localStorage.getItem(ADMIN_DIAG_KEY) === "1";
  } catch {
    return false;
  }
}

export function captureThreadLayout(header: HTMLElement): string {
  const root = document.documentElement;
  const vv = window.visualViewport;
  const r = header.getBoundingClientRect();
  const pt = getComputedStyle(header).paddingTop;
  // every ancestor that would make "position: fixed" relative to it instead of the screen
  const traps: string[] = [];
  for (let el = header.parentElement; el && el !== root; el = el.parentElement) {
    const cs = getComputedStyle(el);
    const why = [
      cs.transform !== "none" ? `transform:${cs.transform}` : "",
      cs.filter !== "none" ? "filter" : "",
      cs.perspective !== "none" ? "perspective" : "",
      cs.willChange.includes("transform") ? "will-change:transform" : "",
      cs.contain.includes("paint") || cs.contain.includes("layout") ? `contain:${cs.contain}` : "",
    ].filter(Boolean);
    if (why.length) {
      const b = el.getBoundingClientRect();
      traps.push(`<${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""} .${String(el.className).slice(0, 40)}> top ${Math.round(b.top)} · ${why.join(" ")}`);
    }
  }
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:0;height:env(safe-area-inset-top);width:0;visibility:hidden";
  document.body.appendChild(probe);
  const env = Math.round(probe.getBoundingClientRect().height);
  probe.remove();
  const container = header.closest(".thread-enter, [class*='fixed']") as HTMLElement | null;
  const c = container?.getBoundingClientRect();
  return [
    `header top ${Math.round(r.top)} · padding-top ${pt} · env inset ${env}`,
    `thread box top ${c ? Math.round(c.top) : "?"} · height ${c ? Math.round(c.height) : "?"}`,
    `scrollY ${Math.round(window.scrollY)} · vv top ${Math.round(vv?.offsetTop ?? 0)} · vv h ${Math.round(vv?.height ?? 0)} · innerH ${window.innerHeight} · screen h ${screen.height}`,
    `html: ${root.className}`,
    `body: overflow ${getComputedStyle(document.body).overflow} · position ${getComputedStyle(document.body).position} · top ${document.body.style.top || "-"}`,
    traps.length ? `fixed-traps:\n${traps.join("\n")}` : "fixed-traps: none",
  ].join("\n");
}

/**
 * AUTOMATIC (owner, 2026-11-05: "why do I have to do all those set up"). On an admin's installed app, the header checks
 * itself shortly after the moments iOS moves things — opening the chat, the keyboard closing, the page or viewport
 * scrolling, coming back to the app — and if its content row sits under the clock it sends captureThreadLayout to
 * POST /api/admin/chat-layout by itself. Event-driven only (no timer while nothing happens), at most one report per
 * 30 s, measures only: nothing on screen moves.
 */
export function watchThreadLayout(header: HTMLElement): () => void {
  const standalone = document.documentElement.classList.contains("pwa-standalone");
  if (!standalone || !isAdminDevice() || window.matchMedia("(min-width: 1024px)").matches) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSent = 0;
  const check = (reason: string) => {
    if (document.visibilityState !== "visible" || !header.isConnected) return;
    const r = header.getBoundingClientRect();
    const contentTop = r.top + (parseFloat(getComputedStyle(header).paddingTop) || 0);
    if (contentTop >= 40) return; // the row clears a 44–59 px status bar with room to spare
    if (Date.now() - lastSent < 30_000) return;
    lastSent = Date.now();
    const capture = `content row top ${Math.round(contentTop)} (needs >= 44)\n${captureThreadLayout(header)}`;
    void fetch("/api/admin/chat-layout", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", keepalive: true, body: JSON.stringify({ capture, reason }) }).catch(() => undefined);
  };
  // after the slide-in and iOS's own late settling — never mid-animation
  const soon = (reason: string) => () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => check(reason), 900);
  };
  const vv = window.visualViewport;
  const onVv = soon("viewport");
  const onScroll = soon("scroll");
  const onFocusOut = soon("keyboard-closed");
  const onVisible = soon("resume");
  const onShow = soon("pageshow");
  vv?.addEventListener("resize", onVv);
  vv?.addEventListener("scroll", onVv);
  window.addEventListener("scroll", onScroll, { passive: true });
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", onShow);
  soon("open")();
  return () => {
    if (timer) clearTimeout(timer);
    vv?.removeEventListener("resize", onVv);
    vv?.removeEventListener("scroll", onVv);
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pageshow", onShow);
  };
}
