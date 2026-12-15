"use client";

import { useState } from "react";

/**
 * Frenzsave — Gift cards & subscriptions (cinematic poster cards)
 * - Tall poster cards (2:3), 2 per row
 * - 4 on the wallet screen, "See all" shows every product
 * - Each card: brand logo, title, price, one-line description
 *
 * Fed by the real store (features/store): products, logos and prices come from
 * the server (supplier cost plus the store margin), never sample values. A tap
 * opens the real buy sheet, where the server checks the price again.
 */

export type SubscriptionProduct = {
  id: string;
  title: string;
  /** the server price, already formatted (e.g. "$11.00") */
  priceLabel: string;
  description: string; // keep short, ~30 chars
  logoUrl?: string;
  posterUrl?: string; // optional full-bleed artwork
  brandColor: string;
  logoMode?: "color" | "white"; // "white" for dark one-colour logos
};

/** Brand light for the poster; any brand not listed gets the Frenz violet. */
const BRAND_COLORS: Record<string, string> = {
  netflix: "#E50914", "google play": "#01875F", spotify: "#1DB954", claude: "#D97757", chatgpt: "#10A37F", openai: "#10A37F",
  youtube: "#FF0000", "apple music": "#FA243C", apple: "#8E8E93", itunes: "#8E8E93", "prime video": "#00A8E1", amazon: "#FF9900",
  "disney+": "#113CCF", disney: "#113CCF", showmax: "#E4007C", dstv: "#0072CE", boomplay: "#F5A623", xbox: "#107C10",
  playstation: "#003791", psn: "#003791", steam: "#66C0F4", canva: "#00C4CC", microsoft: "#D83B01", uber: "#5B5B5B",
  roblox: "#E2231A", "free fire": "#F7931E", pubg: "#F2A900", razer: "#44D62C", nintendo: "#E60012",
};
const WHITE_LOGO = new Set(["apple", "itunes", "uber"]);
export const FRENZ_VIOLET = "#6D28D9";

/** The poster colour and logo treatment for a brand name (case-insensitive, longest match wins). */
export function brandLook(brand: string | null | undefined): { brandColor: string; logoMode?: "white" } {
  const name = (brand ?? "").toLowerCase();
  const key = Object.keys(BRAND_COLORS)
    .sort((x, y) => y.length - x.length)
    .find((k) => name.includes(k));
  const color = key ? BRAND_COLORS[key] : undefined;
  if (!key || !color) return { brandColor: FRENZ_VIOLET };
  return WHITE_LOGO.has(key) ? { brandColor: color, logoMode: "white" } : { brandColor: color };
}

function Icon({ p, size }: { p: SubscriptionProduct; size: number }) {
  const [failed, setFailed] = useState(false);
  return p.logoUrl && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element -- store brand art, small and lazy
    <img
      src={p.logoUrl}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={{
        width: size * 0.62,
        height: size * 0.62,
        objectFit: "contain",
        // "white" turns a dark one-colour logo (Apple, Uber) into a white one
        filter: p.logoMode === "white" ? "brightness(0) invert(1)" : undefined,
      }}
    />
  ) : (
    <span style={{ fontWeight: 900, fontSize: size * 0.45, color: p.brandColor }}>{p.title[0]}</span>
  );
}

function PosterCard({ p, onSelect }: { p: SubscriptionProduct; onSelect?: (p: SubscriptionProduct) => void }) {
  const c = p.brandColor;

  return (
    <button
      type="button"
      onClick={() => onSelect?.(p)}
      aria-label={`${p.title}, ${p.priceLabel}`}
      className="fz-poster"
      style={{
        ...s.card,
        background: p.posterUrl
          ? `center / cover no-repeat url(${p.posterUrl})`
          : // Brand light comes from the top edge and the corners; the middle,
            // where the logo sits, stays dark so the logo stands out.
            `radial-gradient(110% 45% at 50% -5%, ${c}B3 0%, ${c}00 70%),
             radial-gradient(70% 40% at 0% 100%, ${c}59 0%, ${c}00 70%),
             radial-gradient(70% 40% at 100% 100%, ${c}40 0%, ${c}00 70%),
             #0B0714`,
        boxShadow: `0 14px 30px -10px ${c}80, 0 4px 12px rgba(0,0,0,0.25)`,
      }}
    >
      {/* Light streak for a cinematic sheen */}
      <span style={s.sheen} />
      {/* Film grain / vignette */}
      <span style={s.vignette} />

      {/* Hero icon */}
      {!p.posterUrl && (
        <span style={s.heroWrap}>
          {/* Coloured ring of light around a dark centre */}
          <span
            style={{
              ...s.heroGlow,
              background: `radial-gradient(circle, #0B0714 0%, #0B0714 42%, ${c} 62%, ${c}00 74%)`,
            }}
          />
          <span style={s.hero}>
            <Icon p={p} size={110} />
          </span>
        </span>
      )}

      {/* Bottom info */}
      <span style={s.bottomFade} />
      <span style={s.info}>
        <span style={s.title}>{p.title}</span>
        <span style={s.desc}>{p.description}</span>
        <span style={s.price}>{p.priceLabel}</span>
      </span>
    </button>
  );
}

export default function SubscriptionCards({
  products,
  onSelect,
}: {
  products: SubscriptionProduct[];
  onSelect?: (p: SubscriptionProduct) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? products : products.slice(0, 4);

  return (
    <section style={s.section}>
      <style>{css}</style>
      <div style={s.header}>
        <h2 style={s.h2}>Gift cards &amp; subscriptions</h2>
        {products.length > 4 ? (
          <button type="button" style={s.seeAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Show less" : "See all"}
          </button>
        ) : null}
      </div>

      <div style={s.grid}>
        {visible.map((p) => (
          <PosterCard key={p.id} p={p} onSelect={onSelect} />
        ))}
      </div>
    </section>
  );
}

const css = `
.fz-poster { transition: transform .25s ease; }
.fz-poster:active { transform: scale(0.97); }
`;

const s: Record<string, React.CSSProperties> = {
  section: { padding: "8px 20px 28px" },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  h2: { fontSize: 22, fontWeight: 800, margin: 0, color: "#111" },
  seeAll: { background: "none", border: "none", color: "#6D28D9", fontWeight: 700, fontSize: 15, cursor: "pointer", padding: 0 },

  // Two per row, cards taller than wide
  grid: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 },

  card: {
    position: "relative",
    aspectRatio: "2 / 3",
    width: "100%",
    borderRadius: 22,
    overflow: "hidden",
    border: "1px solid rgba(255,255,255,0.08)",
    padding: 0,
    cursor: "pointer",
    textAlign: "left",
    display: "block",
    isolation: "isolate",
  },
  sheen: {
    position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none",
    background: "linear-gradient(115deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 32%)",
  },
  vignette: {
    position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none",
    boxShadow: "inset 0 0 60px rgba(0,0,0,0.55)",
  },
  heroWrap: {
    position: "absolute", left: "50%", top: "36%", transform: "translate(-50%, -50%)",
    zIndex: 2, display: "flex", alignItems: "center", justifyContent: "center",
  },
  heroGlow: {
    position: "absolute", width: 150, height: 150, borderRadius: "50%",
    filter: "blur(16px)", opacity: 0.9,
  },
  hero: {
    position: "relative", display: "flex", alignItems: "center", justifyContent: "center",
    // thin white halo keeps any logo readable on the dark card
    filter: "drop-shadow(0 0 1px rgba(255,255,255,0.9)) drop-shadow(0 0 14px rgba(255,255,255,0.35))",
  },
  bottomFade: {
    position: "absolute", left: 0, right: 0, bottom: 0, height: "55%", zIndex: 2,
    background: "linear-gradient(to top, rgba(6,3,14,0.96) 0%, rgba(6,3,14,0.75) 45%, rgba(6,3,14,0) 100%)",
  },
  info: {
    position: "absolute", left: 12, right: 12, bottom: 12, zIndex: 3,
    display: "flex", flexDirection: "column", gap: 3,
  },
  title: {
    color: "#fff", fontSize: 15, fontWeight: 800, letterSpacing: 0.1,
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
  },
  desc: {
    color: "rgba(255,255,255,0.7)", fontSize: 12,
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
  },
  price: {
    alignSelf: "flex-start", marginTop: 5, padding: "4px 10px", borderRadius: 999,
    background: "rgba(255,255,255,0.16)", backdropFilter: "blur(8px)",
    WebkitBackdropFilter: "blur(8px)", border: "1px solid rgba(255,255,255,0.22)",
    color: "#fff", fontSize: 13, fontWeight: 800,
  },
};
