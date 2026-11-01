/**
 * A fast page's first-paint CSS, written into its own HTML (lib/perf/critical-css.ts). React hoists a `<style>` with
 * `href` + `precedence` into <head> and writes it once, so the header, the paste box and the bottom nav paint with the
 * HTML — no stylesheet request in between. Server component: the string never reaches a client bundle.
 */
export function CriticalStyles({ name, css }: { name: string; css: string }) {
  return (
    <style href={`frenz-critical-${name}`} precedence="frenz-critical">
      {css}
    </style>
  );
}
