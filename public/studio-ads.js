/*
 * Apps Studio ads (0337) — fills the Studio sheet with the paid Apps Studio ads. Loaded ONLY when a visitor reaches for
 * the Studio button (features/more-from-studio/studio-more.tsx); never part of any route's JavaScript. The why and the
 * rules: lib/more-from-studio/studio-ads.ts. Bump `?v=` there whenever this file changes.
 *
 * No framework and no build step: it must stay plain, safe JavaScript. Every text from an ad is set with textContent and
 * every link must be https, so nothing an advertiser typed can become markup.
 */
(function () {
  "use strict";
  if (window.__frenzStudioAds) return;
  window.__frenzStudioAds = 1;

  var d = document;
  var sheet = d.getElementById("frenz-studio");
  var section = d.getElementById("frenz-studio-ads");
  var list = d.getElementById("frenz-studio-ad-list");
  if (!sheet || !section || !list) return;

  var PLACEMENT = "studio_page";
  var PAGE = "studio";
  var BUCKET_MS = 300000;
  var STORE_KEY = "frenz.ads.self.v1";
  var PLACE_KEY = "frenz.ads.place.v1";
  var ingest = sheet.getAttribute("data-ingest") || "";
  var ingestKey = sheet.getAttribute("data-ingest-key") || "";
  var videos = [];
  var open = false;

  /* ───────────────────────── look ───────────────────────── */

  var css =
    ".fsa-card{display:block;overflow:hidden;border-radius:22px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.08);outline:1px solid rgba(0,0,0,.06);outline-offset:-1px}" +
    ".dark .fsa-card{background:#171717;outline-color:rgba(255,255,255,.1)}" +
    ".fsa-media{position:relative;display:block;width:100%;background:#f2f2f7;overflow:hidden}" +
    ".dark .fsa-media{background:#0a0a0a}" +
    ".fsa-media.fsa-video{background:#000}" +
    ".fsa-media img,.fsa-media video{display:block;width:100%;height:100%;object-fit:contain}" +
    ".fsa-media.fsa-og img{object-fit:cover}" +
    ".fsa-play{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;border:0;padding:0;margin:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".fsa-play span{display:flex;align-items:center;justify-content:center;width:58px;height:58px;border-radius:999px;background:rgba(0,0,0,.45);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);color:#fff;transition:opacity .15s}" +
    ".fsa-playing .fsa-play span{opacity:0}" +
    /* the cover: an image over the video until it plays — painted at once, like the feed's videos (owner, 2026-12-04) */
    ".fsa-cover{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;transition:opacity .15s}" +
    ".fsa-started .fsa-cover{opacity:0}" +
    ".fsa-body{display:flex;align-items:center;gap:12px;padding:14px 16px;color:inherit;text-decoration:none;-webkit-tap-highlight-color:transparent}" +
    ".fsa-body:active{opacity:.85}" +
    ".fsa-avatar{display:flex;flex-shrink:0;align-items:center;justify-content:center;width:44px;height:44px;border-radius:12px;background:hsl(var(--frenz-violet)/.12);color:hsl(var(--frenz-violet));font-weight:700;font-size:18px}" +
    ".fsa-text{min-width:0;flex:1}" +
    ".fsa-title{display:block;font-size:15px;font-weight:700;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".fsa-desc{display:-webkit-box;margin-top:4px;font-size:13px;line-height:1.35;color:hsl(var(--frenz-muted));-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
    ".fsa-meta{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;font-weight:500;color:hsl(var(--frenz-violet))}" +
    ".fsa-meta b{font-weight:600;font-size:10.5px;letter-spacing:.02em;text-transform:uppercase;padding:2px 6px;border-radius:6px;background:rgba(0,0,0,.05);color:hsl(var(--frenz-muted))}" +
    ".dark .fsa-meta b{background:rgba(255,255,255,.1)}" +
    ".fsa-cta{display:inline-flex;flex-shrink:0;align-items:center;gap:4px;height:32px;padding:0 12px;border-radius:999px;background:hsl(var(--frenz-violet));color:#fff;font-size:13px;font-weight:600}";
  var style = d.createElement("style");
  style.textContent = css;
  d.head.appendChild(style);

  var SVG_NS = "http://www.w3.org/2000/svg";
  function icon(paths, size) {
    var s = d.createElementNS(SVG_NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("width", String(size));
    s.setAttribute("height", String(size));
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2.4");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    paths.forEach(function (p) {
      var e = d.createElementNS(SVG_NS, "path");
      e.setAttribute("d", p);
      s.appendChild(e);
    });
    return s;
  }
  var PLAY = ["M7 4.5v15l12.5-7.5z"];
  var ARROW = ["M7 17 17 7", "M7 7h10v10"];

  /* ───────────────────────── data ───────────────────────── */

  function readJson(store, k) {
    try {
      var raw = store.getItem(k);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
  function writeJson(store, k, v) {
    try {
      store.setItem(k, JSON.stringify(v));
    } catch (e) {
      /* private mode: the copy in hand still serves */
    }
  }

  function loadPayload() {
    var b = Math.floor(Date.now() / BUCKET_MS);
    var stored = readJson(sessionStorage, STORE_KEY);
    if (stored && stored.v === 1 && stored.b === b) return Promise.resolve(stored);
    return fetch("/api/ads/self?b=" + b)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (p) {
        if (p && p.v === 1 && p.placements) writeJson(sessionStorage, STORE_KEY, p);
        return p;
      })
      .catch(function () { return null; });
  }

  function loadPlace(needed) {
    if (!needed) return Promise.resolve(null);
    var stored = readJson(sessionStorage, PLACE_KEY);
    if (stored) return Promise.resolve(stored);
    return fetch("/api/analytics/context", { credentials: "omit" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j) return null;
        var place = { country: j.country || null, region: j.region || null, city: j.city || null };
        writeJson(sessionStorage, PLACE_KEY, place);
        return place;
      })
      .catch(function () { return null; });
  }

  function same(a, b) {
    return String(a).toLowerCase() === String(b).toLowerCase();
  }
  /* lib/ads-platform/targeting.ts locationAllowed: no targets = everyone, an unknown visitor sees untargeted ads only */
  function placeAllowed(locs, place) {
    if (!locs || !locs.length) return true;
    if (!place || !place.country) return false;
    return locs.some(function (t) {
      if (String(t.country).toUpperCase() !== String(place.country).toUpperCase()) return false;
      if (t.region && (!place.region || !same(t.region, place.region))) return false;
      if (t.city && (!place.city || !same(t.city, place.city))) return false;
      return true;
    });
  }

  /* owner 2026-12-03: apps matching what this device saves come first (lib/ads-platform/interests.ts — the same profile,
     decayed by half every 14 days; each ad's topics `tp` come from the server). Nothing is removed. */
  function byInterest(ads) {
    var s = readJson(localStorage, "frenz.interests.v1");
    if (!s || s.v !== 1 || !s.t) return ads;
    var k = Math.pow(0.5, Math.max(0, Date.now() - s.at) / 86400000 / 14);
    function score(ad) {
      var n = 0;
      (ad.tp || []).forEach(function (t) { n += (s.t[t] || 0) * k; });
      return n;
    }
    return ads
      .map(function (ad, i) { return { ad: ad, i: i, s: score(ad) }; })
      .sort(function (a, b) { return b.s - a.s || a.i - b.i; })
      .map(function (x) { return x.ad; });
  }

  function live(ad, now) {
    return Date.parse(ad.start) <= now && now < Date.parse(ad.end);
  }

  function httpsUrl(u) {
    if (typeof u !== "string" || !u) return null;
    try {
      var x = new URL(u, location.href);
      return x.protocol === "https:" ? x.href : null;
    } catch (e) {
      return null;
    }
  }

  function hostOf(u) {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  }

  /* ───────────────────────── events (features/ads-platform/ad-events-client.ts) ───────────────────────── */

  var queue = [];
  var flushTimer = null;
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, function (c) {
      return (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16);
    });
  }
  function optedOut() {
    try {
      return localStorage.getItem("frenz_analytics_off") === "1";
    } catch (e) {
      return false;
    }
  }
  function visitor() {
    try {
      return localStorage.getItem("frenz_vid");
    } catch (e) {
      return null;
    }
  }
  function track(view, type) {
    if (view.sent[type]) return;
    view.sent[type] = 1;
    if (!ingest || !ingestKey || optedOut()) return;
    queue.push({ id: uuid(), c: view.c, cr: view.cr, t: type, p: PAGE, v: visitor(), ts: Date.now() });
    if (queue.length >= 20) flush(false);
    else if (!flushTimer) flushTimer = setTimeout(function () { flush(false); }, 4000);
  }
  function flush(unloading) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!queue.length) return;
    var batch = queue.splice(0, 20);
    fetch(ingest + "/rest/v1/rpc/track_ad_events", {
      method: "POST",
      keepalive: true,
      headers: { apikey: ingestKey, Authorization: "Bearer " + ingestKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_rows: batch }),
    }).then(
      function (r) {
        if (!r.ok && !unloading) queue = batch.concat(queue);
      },
      function () {
        if (!unloading) queue = batch.concat(queue);
      },
    );
  }
  d.addEventListener("visibilitychange", function () {
    if (d.visibilityState === "hidden") flush(true);
  });
  window.addEventListener("pagehide", function () { flush(true); });

  /* a view counts when at least half the card stays on screen for one second, with the tab visible (IMPRESSION_RULE) */
  var seenIO =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (e) {
              var view = e.target.__fsaView;
              if (!view) return;
              if (e.isIntersecting && e.intersectionRatio >= 0.5 && d.visibilityState === "visible") {
                track(view, "visible");
                if (!view.hold) {
                  view.hold = setTimeout(function () {
                    view.hold = null;
                    if (d.visibilityState !== "visible" || !open) return;
                    track(view, "impression");
                    seenIO.unobserve(e.target);
                  }, 1000);
                }
              } else if (view.hold) {
                clearTimeout(view.hold);
                view.hold = null;
              }
            });
          },
          { threshold: [0.5] },
        )
      : null;

  /*
    🔴 NOTHING LOADS UNTIL A TAP, AND A SCROLL PAUSES (owner, 2026-12-04: "make videos here … pause when a user scroll …
    the first video's cover should always show first and instant and not start loading when the modal opens"). A card's
    video has no file at all until its play button is tapped (data-src → src); the cover is an <img>. A playing video
    that is scrolled partly out of the sheet (under 75 % in view) pauses at once.
  */
  var playIO =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (e) {
              var v = e.target.__fsaVideo;
              if (v && !v.paused && (!e.isIntersecting || e.intersectionRatio < 0.75)) v.pause();
            });
          },
          { root: sheet, threshold: [0, 0.75] },
        )
      : null;

  /* ───────────────────────── cards ───────────────────────── */

  function ratioOf(ad) {
    var r = ad.w && ad.h ? ad.w / ad.h : 16 / 10;
    /* the whole picture, never cropped — between a tall 4:5 and a wide 1.91:1 */
    return Math.max(0.8, Math.min(1.91, r));
  }

  function warmImage(src) {
    if (!src) return;
    var i = new Image();
    i.decoding = "async";
    i.src = src;
  }

  function pauseOthers(except) {
    videos.forEach(function (v) {
      if (v !== except && !v.paused) v.pause();
    });
  }

  function card(ad) {
    var url = httpsUrl(ad.url);
    if (!url) return null;
    var view = { c: ad.c, cr: ad.cr, sent: {}, hold: null };
    var li = d.createElement("li");
    li.className = "fsa-card";
    li.setAttribute("data-end", ad.end);
    li.__fsaView = view;

    var media = httpsUrl(ad.media);
    var thumb = httpsUrl(ad.thumb);
    var title = ad.headline || ad.sponsor || hostOf(url);

    function openLink(a) {
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer sponsored";
      a.addEventListener("click", function () {
        track(view, "click");
        flush(false);
      });
    }

    if (ad.mediaType === "video" && media) {
      var box = d.createElement("div");
      box.className = "fsa-media fsa-video";
      box.style.aspectRatio = String(ratioOf(ad));
      var v = d.createElement("video");
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.setAttribute("webkit-playsinline", "");
      v.preload = "none";
      if (thumb) v.poster = thumb;
      // the file is attached on the first tap — opening the sheet loads no video
      v.setAttribute("data-src", media);
      v.setAttribute("aria-label", title);
      var btn = d.createElement("button");
      btn.type = "button";
      btn.className = "fsa-play";
      btn.setAttribute("aria-label", "Play video");
      var dot = d.createElement("span");
      dot.appendChild(icon(PLAY, 26));
      btn.appendChild(dot);
      btn.addEventListener("click", function () {
        if (!v.paused) {
          v.pause();
          return;
        }
        pauseOthers(v);
        if (!v.getAttribute("src")) {
          v.src = v.getAttribute("data-src");
          v.preload = "auto";
        }
        box.classList.add("fsa-started");
        v.muted = false;
        var p = v.play();
        if (p && p.catch) {
          p.catch(function () {
            /* a browser that refuses sound without its own gesture still plays, muted */
            v.muted = true;
            v.play().catch(function () {});
          });
        }
      });
      v.addEventListener("play", function () {
        box.classList.add("fsa-playing");
        btn.setAttribute("aria-label", "Pause video");
        track(view, "video_start");
      });
      v.addEventListener("pause", function () {
        box.classList.remove("fsa-playing");
        btn.setAttribute("aria-label", "Play video");
      });
      v.addEventListener("ended", function () {
        track(view, "video_complete");
      });
      box.appendChild(v);
      if (thumb) {
        var cover = d.createElement("img");
        cover.className = "fsa-cover";
        cover.alt = "";
        cover.decoding = "async";
        cover.src = thumb;
        box.appendChild(cover);
      }
      box.appendChild(btn);
      li.appendChild(box);
      videos.push(v);
      box.__fsaVideo = v;
      if (playIO) playIO.observe(box);
    } else if (media) {
      var a = d.createElement("a");
      openLink(a);
      a.className = "fsa-media" + (ad.mediaType === "link" ? " fsa-og" : "");
      a.style.aspectRatio = ad.mediaType === "link" ? "1.91" : String(ratioOf(ad));
      a.setAttribute("aria-hidden", "true");
      a.tabIndex = -1;
      var img = d.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.src = media;
      a.appendChild(img);
      li.appendChild(a);
      warmImage(media);
    }

    var body = d.createElement("a");
    openLink(body);
    body.className = "fsa-body";
    if (!media) {
      var av = d.createElement("span");
      av.className = "fsa-avatar";
      av.setAttribute("aria-hidden", "true");
      av.textContent = (ad.sponsor || title || "?").trim().charAt(0).toUpperCase();
      body.appendChild(av);
    }
    var text = d.createElement("span");
    text.className = "fsa-text";
    var t = d.createElement("span");
    t.className = "fsa-title";
    t.textContent = title;
    text.appendChild(t);
    if (ad.body) {
      var desc = d.createElement("span");
      desc.className = "fsa-desc";
      desc.textContent = ad.body;
      text.appendChild(desc);
    }
    var meta = d.createElement("span");
    meta.className = "fsa-meta";
    var tag = d.createElement("b");
    tag.textContent = "Sponsored";
    meta.appendChild(tag);
    meta.appendChild(d.createTextNode(hostOf(url)));
    text.appendChild(meta);
    body.appendChild(text);
    var cta = d.createElement("span");
    cta.className = "fsa-cta";
    cta.appendChild(d.createTextNode("Open"));
    cta.appendChild(icon(ARROW, 14));
    body.appendChild(cta);
    li.appendChild(body);

    if (seenIO) seenIO.observe(li);
    return li;
  }

  function render(ads) {
    var now = Date.now();
    var n = 0;
    ads.forEach(function (ad) {
      if (!live(ad, now)) return;
      var li = card(ad);
      if (!li) return;
      list.appendChild(li);
      n++;
    });
    if (!n) return;
    section.hidden = false;
    var empty = sheet.querySelector("[data-studio-empty]");
    if (empty) empty.hidden = true;
  }

  /* ───────────────────────── the sheet opening and closing ───────────────────────── */

  function onOpen() {
    open = true;
    var now = Date.now();
    /* a campaign that ended while the page stayed open leaves at once */
    Array.prototype.slice.call(list.children).forEach(function (li) {
      if (Date.parse(li.getAttribute("data-end")) <= now) li.remove();
    });
    if (!list.children.length) section.hidden = true;
  }
  function onClose() {
    open = false;
    pauseOthers(null);
    flush(false);
  }
  sheet.addEventListener("toggle", function (e) {
    if (e.newState === "open") onOpen();
    else onClose();
  });

  loadPayload().then(function (p) {
    var pl = p && p.enabled && p.placements ? p.placements[PLACEMENT] : null;
    var ads = pl && Array.isArray(pl.ads) ? pl.ads : [];
    if (!ads.length) return;
    var targeted = ads.some(function (a) { return a.locs && a.locs.length; });
    return loadPlace(targeted).then(function (place) {
      render(byInterest(ads.filter(function (a) { return placeAllowed(a.locs, place); })));
      var isOpen = false;
      try {
        isOpen = sheet.matches(":popover-open");
      } catch (e) {
        isOpen = false;
      }
      if (isOpen) onOpen();
    });
  });
})();
