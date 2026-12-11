/*
  Monetag PUSH — its OWN service worker, in its own scope (/monetag/), never the app's /sw.js (owner, 2026-12-11, chose
  "B": keep the app's own pushes AND have Monetag push).

  Why a second worker: a service-worker registration holds exactly ONE push subscription. When Monetag's push code ran
  inside /sw.js (07-26) it replaced the app's subscription, and likes/messages stopped arriving (monetag-push-hijack,
  07-27). Here Monetag registers THIS file (the tag's `sw=` option, lib/monetization/monetag.ts withMonetagSw), so it
  gets a registration — and a subscription — of its own, and the app's /sw.js keeps its own. Its scope (/monetag/) holds
  no page, so it never controls or caches any page of the app.

  The zone is the Push Notifications zone configured in Admin → Monetization (tag z=11414717).
*/
self.options = { "domain": "5gvci.com", "zoneId": 11414717 };
self.lary = "";
importScripts("https://5gvci.com/act/files/service-worker.min.js?r=sw");
