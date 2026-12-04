import { HERO_KEY } from "@/features/downloads/hero-rotation";

/**
 * Rendered by a page that shows the hero VIDEOS, right before its hero (server markup, runs while the HTML is parsed —
 * before the hero paints). The <head> boot script (HERO_BOOT_JS) may have chosen the robot's layout and strip colour from
 * the last visit; with videos there is no robot, so this puts the wave's layout and colour back before anything is drawn
 * and makes the next visit start there too. The status-bar strip (theme-color) is BLACK over the videos (owner, 2026-12-04:
 * "turn the purple safe area theme to black"). Never throws.
 */
export function HeroVideoBoot() {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `try{var d=document.documentElement;d.removeAttribute("data-hero");d.removeAttribute("data-hero-top");try{localStorage.setItem("${HERO_KEY}","wave")}catch(e){}var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)m[i].setAttribute("content","#000000")}catch(e){}`,
      }}
    />
  );
}
