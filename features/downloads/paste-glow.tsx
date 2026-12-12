/**
 * The paste box's electric glow (owner 2026-12-11: "the stripe electric blue to purple under the paste box … like on the
 * sculpture … it should reach half of the paste box … in light mode a bit thinner"). Drawn the way the sculpture's traced
 * glow was: a light core line on the card's own edge and a soft blur spreading inward and outward, blue to lilac, fading
 * out from the middle of the card up. One inline SVG, no image, no animation — globals.css .fz-paste-glow sizes it.
 * Plain percentages only (no calc() in SVG attributes: iOS Safari does not take it).
 */
export function PasteGlow() {
  return (
    <svg className="fz-paste-glow" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="fz-paste-glow-color" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0a84ff" />
          <stop offset="1" stopColor="#6c4dff" />
        </linearGradient>
        <linearGradient id="fz-paste-glow-core" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8cc4ff" />
          <stop offset="1" stopColor="#b3a3ff" />
        </linearGradient>
        <linearGradient id="fz-paste-glow-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.3" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.48" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id="fz-paste-glow-mask" maskContentUnits="objectBoundingBox">
          <rect x="-0.2" y="0" width="1.4" height="1.3" fill="url(#fz-paste-glow-fade)" />
        </mask>
        <filter id="fz-paste-glow-blur" x="-10%" y="-20%" width="120%" height="140%">
          <feGaussianBlur stdDeviation="4.5" />
        </filter>
        <filter id="fz-paste-glow-blur-thin" x="-10%" y="-20%" width="120%" height="140%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <g mask="url(#fz-paste-glow-mask)">
        <rect className="fz-paste-glow__halo" x="0" y="0" width="100%" height="100%" rx="22" fill="none" stroke="url(#fz-paste-glow-color)" filter="url(#fz-paste-glow-blur)" />
        <rect className="fz-paste-glow__core" x="0" y="0" width="100%" height="100%" rx="22" fill="none" stroke="url(#fz-paste-glow-core)" />
      </g>
    </svg>
  );
}
