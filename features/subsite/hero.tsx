import type { CSSProperties, ReactNode } from "react";

/*
  A subdomain page's opening over its Blender room (owner, 2026-12-12: emmanuelstudio's page heroes, the text on the
  render; download. first, then ad.). The same layout as download.frenzsave.com's hero (features/download-site/
  studio-css.ts), for the plain-HTML subsites (lib/subsites/document.ts): no React runtime, no stylesheet, so the CSS
  rides inline with the hero itself.

  The picture is a CSS background on purpose: only the one picture this visitor's screen needs is downloaded (phone,
  wide, or wide and sharp), never all three, and the headline stays the page's largest paint. The page stays plain
  white (hard law): the picture fades into it through a MASK, never a gradient laid over the page.
*/

export type HeroArt = { tall: string; wide: string; wide2: string };

export const SUBSITE_HERO_CSS =
  "body{overflow-x:clip}" +
  ".sh-hero{position:relative;isolation:isolate}" +
  ".sh-art{position:absolute;top:0;left:50%;width:100vw;margin-left:-50vw;z-index:-1;aspect-ratio:10/16;background:var(--sh-tall) 50% 0/100% auto no-repeat;-webkit-mask-image:linear-gradient(#000 62%,transparent 96%);mask-image:linear-gradient(#000 62%,transparent 96%);pointer-events:none}" +
  ".sh-body{position:relative;padding-top:calc(60vw + .75rem)}" +
  "@media (min-width:768px){.sh-art{aspect-ratio:2/1;background-image:var(--sh-wide)}.sh-body{padding-top:calc(50vw - 5rem)}}" +
  "@media (min-width:1024px){.sh-hero{min-height:clamp(34rem,78svh,50rem);display:grid;align-items:center}" +
  ".sh-art{bottom:0;aspect-ratio:auto;background-size:cover;background-position:70% 45%;-webkit-mask-image:linear-gradient(#000 80%,transparent),linear-gradient(90deg,transparent 26%,#000 54%);-webkit-mask-composite:source-in;mask-image:linear-gradient(#000 80%,transparent),linear-gradient(90deg,transparent 26%,#000 54%);mask-composite:intersect}" +
  ".sh-body{padding-top:0}.sh-body>*{max-width:min(40rem,47%)}}" +
  "@media (min-width:1600px){.sh-art{background-image:var(--sh-wide2)}}" +
  "@media (min-width:1024px) and (min-resolution:1.5dppx){.sh-art{background-image:var(--sh-wide2)}}";

const url = (src: string) => `url(${src})`;

/** The page's opening with its picture behind it; with no picture, just the opening. */
export function ArtHero({ art, scene, className, children, label }: { art: HeroArt | null; scene?: string; className?: string; children: ReactNode; label?: string }) {
  if (!art) return <div className={className}>{children}</div>;
  const vars = { "--sh-tall": url(art.tall), "--sh-wide": url(art.wide), "--sh-wide2": url(art.wide2) } as CSSProperties;
  return (
    <section className="sh-hero" data-hero-scene={scene} style={vars} aria-label={label}>
      <style dangerouslySetInnerHTML={{ __html: SUBSITE_HERO_CSS }} />
      <div className="sh-art" aria-hidden />
      <div className={`sh-body ${className ?? ""}`}>{children}</div>
    </section>
  );
}
