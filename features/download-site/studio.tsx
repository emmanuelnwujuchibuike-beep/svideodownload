import type { CSSProperties, ReactNode } from "react";

import { downloadHeroScene, splitHeadline, type DownloadHeroScene } from "@/lib/download-site/hero-art";
import { cn } from "@/lib/utils";

import { DOWNLOAD_HERO_IMAGES } from "./hero-images";

/*
  download.frenzsave.com's page opening and headings, in emmanuelstudio's style (owner, 2026-12-12). Server components
  with no client JavaScript; the look and the motion are features/download-site/studio-css.ts.

  The hero: the page's Blender room (lib/download-site/hero-art.ts) behind it, the text and the REAL paste box on top
  of it. The picture is a CSS background on purpose — only the one picture this visitor sees is downloaded (day or
  night render, phone or wide crop), never all four.
*/

const url = (src: string) => `url(${src})`;

/** The CSS variables that pick this scene's pictures (studio-css.ts chooses by width and theme). */
export function heroArtVars(scene: DownloadHeroScene): CSSProperties {
  const art = DOWNLOAD_HERO_IMAGES[scene] ?? DOWNLOAD_HERO_IMAGES.home;
  if (!art) return {};
  return {
    "--dls-day-tall": url(art.day.tall),
    "--dls-day-wide": url(art.day.wide),
    "--dls-day-wide2": url(art.day.wide2),
    "--dls-night-tall": url(art.night.tall),
    "--dls-night-wide": url(art.night.wide),
    "--dls-night-wide2": url(art.night.wide2),
  } as CSSProperties;
}

/** A headline in two weights: the first part bold, the rest light (splitHeadline). */
export function TwoWeight({ text }: { text: string }) {
  const { bold, light } = splitHeadline(text);
  return (
    <>
      <b>{bold}</b>
      {light ? <span> {light}</span> : null}
    </>
  );
}

export function DownloadHero({
  page,
  group,
  eyebrow,
  icon,
  title,
  lead,
  crumbs,
  notes,
  children,
}: {
  /** the page's path or slug ("/" for the home), which picks its scene */
  page: string;
  /** a keyword page's topic group, for its scene */
  group?: string;
  eyebrow: string;
  icon?: ReactNode;
  title: string;
  /** a line under the headline — none on download.frenzsave.com (owner 2026-12-13: removed, the paste box sits higher) */
  lead?: ReactNode;
  /** the breadcrumb trail, set on the wall above the eyebrow */
  crumbs?: ReactNode;
  /** the lines under the paste box */
  notes?: ReactNode;
  /** the paste box */
  children?: ReactNode;
}) {
  const scene = downloadHeroScene(page, group) ?? "home";
  return (
    <section className="dls-hero" data-hero-scene={scene} style={heroArtVars(scene)}>
      <div className="dls-art" aria-hidden />
      <div className="container max-w-6xl">
        <div className="dls-body">
          {crumbs ? <div className="dls-crumbs">{crumbs}</div> : null}
          <p className="dls-eyebrow">
            {icon}
            {eyebrow}
          </p>
          <h1 className="dls-title">
            <TwoWeight text={title} />
          </h1>
          {lead ? <p className="dls-lead">{lead}</p> : null}
          {children ? <div className="dls-tool dls-wide">{children}</div> : null}
          {notes ? <div className="dls-notes">{notes}</div> : null}
        </div>
      </div>
    </section>
  );
}

/** A section heading: "01 —— HOW IT WORKS" over a two-weight title, emmanuelstudio's chapter opening. */
export function StudioHeading({
  id,
  index,
  kicker,
  title,
  lead,
  className,
  as: H = "h2",
}: {
  id?: string;
  index?: string;
  kicker: string;
  title: string;
  lead?: ReactNode;
  className?: string;
  as?: "h2" | "h3";
}) {
  return (
    <div className={cn("dls-rise", className)}>
      <p className="dls-kicker">
        {index ? <i>{index}</i> : null}
        <em>{kicker}</em>
      </p>
      <H id={id} className="dls-h2">
        <TwoWeight text={title} />
      </H>
      {lead ? <div className="mt-5 max-w-xl text-[16.5px] leading-relaxed text-muted-foreground">{lead}</div> : null}
    </div>
  );
}

/** emmanuelstudio's process line: a wave through numbered stops, drawn as the section scrolls in (studio-css.ts). */
export function StepsWave({ steps }: { steps: readonly { title: string; text: string }[] }) {
  const n = steps.length;
  const w = 1200;
  const pts = steps.map((_, i) => ({ x: (w / n) * i + 24, y: i % 2 ? 92 : 24 }));
  const d = `M ${pts[0]!.x} ${pts[0]!.y} ` + pts.slice(1).map((p, i) => `C ${pts[i]!.x + w / n / 2} ${pts[i]!.y}, ${p.x - w / n / 2} ${p.y}, ${p.x} ${p.y}`).join(" ") + ` C ${pts[n - 1]!.x + w / n / 2} ${pts[n - 1]!.y}, ${w - 40} ${n % 2 ? 92 : 24}, ${w} ${n % 2 ? 80 : 36}`;
  return (
    <div className="mt-14">
      <svg className="dls-wave hidden md:block" viewBox={`0 0 ${w} 120`} aria-hidden>
        <defs>
          <linearGradient id="dls-wave-ink" x1="0" x2="1">
            <stop offset="0" stopColor="hsl(var(--frenz-violet))" />
            <stop offset="1" stopColor="hsl(var(--frenz-blue))" />
          </linearGradient>
        </defs>
        <path d={d} pathLength={1} />
        {pts.map((p) => (
          <circle key={p.x} cx={p.x} cy={p.y} r="11" />
        ))}
      </svg>
      <ol className="dls-rows dls-steps md:-mt-2" style={{ "--n": n } as CSSProperties}>
        {steps.map((s, i) => (
          <li key={s.title} className={cn("md:pr-6", i % 2 ? "md:pt-16" : "")}>
            <span className="text-[12px] font-semibold tracking-[0.16em] text-frenz-violet">0{i + 1}</span>
            <h3 className="mt-2 flex items-center gap-2 font-brand text-[1.6rem] font-bold tracking-[-0.03em]">{s.title}</h3>
            <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-muted-foreground">{s.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
