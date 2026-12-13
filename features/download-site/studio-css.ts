/*
  download.frenzsave.com in emmanuelstudio's style (owner, 2026-12-12): a Blender-rendered room behind each page's
  opening with the text ON TOP of it, headlines in two weights, ruled rows, and the same on-scroll motion.

  Plain CSS, written into every page's HTML by app/(download)/download-site/layout.tsx (React hoists the <style> into
  <head> and sends it once), so the hero paints from the first byte — no stylesheet round trip (lib/perf/critical-css.ts).

  The motion is emmanuelstudio's (src/styles/motion.css): CSS scroll-driven animations only. No script, no scroll
  listener, nothing running while the page sits still — the browser's compositor drives it as you scroll, and a browser
  without `animation-timeline` simply shows the page still. Everything is off with reduced motion.

  The page itself stays plain white (hard law); the picture fades into it at its foot through a MASK, never a gradient
  laid over the page.
*/
export const STUDIO_CSS = `
.dls-hero{position:relative;isolation:isolate;overflow:clip;margin-top:calc(-4rem - env(safe-area-inset-top));padding-top:calc(4rem + env(safe-area-inset-top))}
.dls-art{position:absolute;inset:0 0 auto;z-index:-1;aspect-ratio:10/16;background:var(--dls-day-tall) 50% 0/100% auto no-repeat;-webkit-mask-image:linear-gradient(#000 62%,transparent 96%);mask-image:linear-gradient(#000 62%,transparent 96%);pointer-events:none}
.dark .dls-art{background-image:var(--dls-night-tall)}
.dls-body{position:relative;padding:calc(58vw - 1.5rem) 0 3rem}
.dls-eyebrow{display:flex;align-items:center;gap:.75rem;font-size:11.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:hsl(var(--foreground)/.62)}
.dls-eyebrow:before{content:"";width:2.25rem;height:1px;background:currentColor;opacity:.55}
.dls-eyebrow svg{width:14px;height:14px}
.dls-title{margin-top:1.25rem;max-width:15ch;font-family:var(--font-brand),var(--font-sans),system-ui,sans-serif;font-size:clamp(2.5rem,1.35rem + 5.2vw,5.6rem);line-height:.98;letter-spacing:-.045em;text-wrap:balance;color:hsl(var(--foreground))}
.dls-title b{font-weight:700}
.dls-title span{font-weight:300}
.dls-lead{margin-top:1.25rem;max-width:36rem;font-size:17px;line-height:1.6;color:hsl(var(--foreground)/.72);text-wrap:pretty}
.dls-tool{margin-top:2rem;max-width:44rem}
.dls-notes{margin-top:1.1rem;max-width:40rem;font-size:13.5px;color:hsl(var(--muted-foreground))}
.dls-crumbs{display:flex;flex-wrap:wrap;gap:.5rem;font-size:13px;color:hsl(var(--foreground)/.6);margin-bottom:1.5rem}
.dls-crumbs a:hover{color:hsl(var(--foreground))}
@media (min-width:768px){
.dls-art{aspect-ratio:2/1;background-image:var(--dls-day-wide);background-size:100% auto}
.dark .dls-art{background-image:var(--dls-night-wide)}
.dls-body{padding-top:calc(50vw - 9rem)}
}
@media (min-width:1024px){
.dls-hero{min-height:clamp(40rem,92svh,58rem);display:grid;align-items:center}
.dls-art{inset:0;aspect-ratio:auto;background-size:cover;background-position:70% 45%;-webkit-mask-image:linear-gradient(#000 80%,transparent),linear-gradient(90deg,transparent 26%,#000 54%);-webkit-mask-composite:source-in;mask-image:linear-gradient(#000 80%,transparent),linear-gradient(90deg,transparent 26%,#000 54%);mask-composite:intersect}
.dls-body{padding:3.5rem 0 4.5rem}
.dls-body>*{max-width:min(44rem,54%)}
.dls-body>.dls-wide{max-width:min(46rem,56%)}
}
@media (min-width:1600px){.dls-art{background-image:var(--dls-day-wide2)}.dark .dls-art{background-image:var(--dls-night-wide2)}}
@media (min-width:1024px) and (min-resolution:1.5dppx){.dls-art{background-image:var(--dls-day-wide2)}.dark .dls-art{background-image:var(--dls-night-wide2)}}

/* the platform, guide and keyword pages: their own sections in the same type, and the same motion below */
.dls-page h2{font-family:var(--font-brand),var(--font-sans),system-ui,sans-serif;font-weight:700;letter-spacing:-.035em}
.dls-kicker{display:flex;align-items:center;gap:.75rem;font-size:11.5px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;color:hsl(var(--foreground)/.55)}
.dls-kicker i{font-style:normal;color:hsl(var(--frenz-violet))}
.dls-kicker:after{content:"";flex:0 0 2.25rem;height:1px;background:currentColor;opacity:.5;order:1}
.dls-kicker em{font-style:normal;order:2}
.dls-h2{margin-top:1rem;max-width:20ch;font-family:var(--font-brand),var(--font-sans),system-ui,sans-serif;font-size:clamp(2rem,1.3rem + 3vw,3.6rem);line-height:1.02;letter-spacing:-.04em;text-wrap:balance}
.dls-h2 b{font-weight:700;display:block}
.dls-h2 span{font-weight:300}
.dls-big{font-family:var(--font-brand),var(--font-sans),system-ui,sans-serif;font-weight:300;font-size:clamp(2.4rem,1.6rem + 3.4vw,4.4rem);line-height:1;letter-spacing:-.045em}
.dls-rule{border-top:1px solid hsl(var(--foreground)/.85)}
.dark .dls-rule{border-top-color:hsl(var(--foreground)/.35)}
.dls-hair>*+*{border-top:1px solid hsl(var(--border))}
.dls-steps{display:grid;gap:2.5rem}
@media (min-width:768px){.dls-steps{grid-template-columns:repeat(var(--n),1fr);gap:1.5rem}}
.dls-wave{width:100%;height:auto;overflow:visible}
.dls-wave path{fill:none;stroke:url(#dls-wave-ink);stroke-width:2.5;stroke-linecap:round}
.dls-wave circle{fill:hsl(var(--background));stroke:hsl(var(--frenz-violet));stroke-width:2.5}

@media (prefers-reduced-motion:no-preference){
.dls-title{animation:dls-rise-in .9s cubic-bezier(.16,1,.3,1) both}
@media (min-width:1024px){.dls-art{animation:dls-push 18s cubic-bezier(.16,1,.3,1) both}}
@supports (animation-timeline:view()){
.dls-art{animation:dls-push 18s cubic-bezier(.16,1,.3,1) both,dls-drift linear both;animation-timeline:auto,scroll(root);animation-range:normal,0 100vh}
@media (max-width:1023px){.dls-art{animation:dls-drift linear both;animation-timeline:scroll(root);animation-range:0 100vh}}
.dls-header{animation:dls-hdr linear both;animation-timeline:scroll(root);animation-range:0 6rem}
.dls-rise{animation:dls-up linear both;animation-timeline:view();animation-range:cover 0% cover 20%}
.dls-wave path{stroke-dasharray:1;stroke-dashoffset:1;animation:dls-draw linear both;animation-timeline:view();animation-range:cover 5% cover 45%}
.dls-page section:not(.dls-hero) h2,.dls-page article h2{animation:dls-up linear both;animation-timeline:view();animation-range:cover 0% cover 18%}
@media (min-width:768px){
.dls-page section:not(.dls-hero) li,.dls-page article li{animation:dls-up linear both;animation-timeline:view();animation-range:cover 0% cover 16%}
.dls-rows>*{animation:dls-up linear both;animation-timeline:view();animation-range:cover 0% cover 18%}
.dls-side>*{animation:dls-side linear both;animation-timeline:view();animation-range:cover 0% cover 18%}
}
}
}
@keyframes dls-rise-in{from{transform:translateY(1.75rem)}}
@keyframes dls-push{from{scale:1.05}}
@keyframes dls-drift{to{translate:0 9%}}
@keyframes dls-hdr{from{background-color:transparent;border-bottom-color:transparent;-webkit-backdrop-filter:none;backdrop-filter:none}}
@keyframes dls-up{from{opacity:0;translate:0 3.5rem}}
@keyframes dls-side{from{opacity:0;translate:-2.5rem 0}}
@keyframes dls-draw{to{stroke-dashoffset:0}}
`;
