"use client";

import { useState } from "react";

/**
 * Frenzsave — Gift cards & subscriptions (cinematic poster cards)
 * - Tall poster cards (2:3), 2 per row
 * - 4 featured on the wallet screen, "See all" shows all 20
 * - Each card: brand icon, title, price, one-line description
 *
 * Prices are SAMPLE values. Icons load from a dev favicon service so the
 * cards render now; for launch, use the official logos / card art from
 * your gift card supplier (set logoUrl and posterUrl).
 */

export type SubscriptionProduct = {
  id: string;
  title: string;
  price: number;
  description: string; // keep short, ~30 chars
  logoUrl?: string;
  posterUrl?: string; // optional full-bleed artwork
  brandColor: string;
  logoMode?: "color" | "white"; // "white" for dark one-colour logos
  featured?: boolean;
};

const devLogo = (domain: string) =>
  `https://www.google.com/s2/favicons?domain=${domain}&sz=256`;

export const SAMPLE_PRODUCTS: SubscriptionProduct[] = [
  { id: "netflix", title: "Netflix", price: 15.49, description: "1 month Standard", logoUrl: devLogo("netflix.com"), brandColor: "#E50914", featured: true },
  { id: "google-play", title: "Google Play", price: 10, description: "Apps, games & more", logoUrl: devLogo("play.google.com"), brandColor: "#01875F", featured: true },
  { id: "spotify", title: "Spotify Premium", price: 11.99, description: "1 month ad‑free music", logoUrl: devLogo("spotify.com"), brandColor: "#1DB954", featured: true },
  { id: "claude-pro", title: "Claude Pro", price: 20, description: "1 month AI assistant", logoUrl: devLogo("claude.ai"), brandColor: "#D97757", featured: true },
  { id: "chatgpt-plus", title: "ChatGPT Plus", price: 20, description: "1 month AI assistant", logoUrl: devLogo("chatgpt.com"), brandColor: "#10A37F" },
  { id: "youtube-premium", title: "YouTube Premium", price: 13.99, description: "No ads, background play", logoUrl: devLogo("youtube.com"), brandColor: "#FF0000" },
  { id: "apple-music", title: "Apple Music", price: 10.99, description: "1 month streaming", logoUrl: devLogo("music.apple.com"), brandColor: "#FA243C" },
  { id: "apple-gift", title: "Apple Gift Card", price: 25, description: "App Store & iCloud", logoUrl: devLogo("apple.com"), brandColor: "#8E8E93", logoMode: "white" },
  { id: "prime-video", title: "Prime Video", price: 8.99, description: "1 month movies & shows", logoUrl: devLogo("primevideo.com"), brandColor: "#00A8E1" },
  { id: "disney-plus", title: "Disney+", price: 9.99, description: "1 month streaming", logoUrl: devLogo("disneyplus.com"), brandColor: "#113CCF" },
  { id: "showmax", title: "Showmax", price: 6, description: "African originals", logoUrl: devLogo("showmax.com"), brandColor: "#E4007C" },
  { id: "dstv", title: "DStv Compact", price: 12, description: "1 month TV bouquet", logoUrl: devLogo("dstv.com"), brandColor: "#0072CE" },
  { id: "boomplay", title: "Boomplay", price: 2, description: "1 month premium", logoUrl: devLogo("boomplay.com"), brandColor: "#F5A623" },
  { id: "xbox-game-pass", title: "Xbox Game Pass", price: 16.99, description: "Hundreds of games", logoUrl: devLogo("xbox.com"), brandColor: "#107C10" },
  { id: "playstation-plus", title: "PlayStation Plus", price: 9.99, description: "1 month online play", logoUrl: devLogo("playstation.com"), brandColor: "#003791" },
  { id: "steam", title: "Steam Wallet", price: 20, description: "PC games & DLC", logoUrl: devLogo("steampowered.com"), brandColor: "#66C0F4" },
  { id: "canva-pro", title: "Canva Pro", price: 14.99, description: "Pro design tools", logoUrl: devLogo("canva.com"), brandColor: "#00C4CC" },
  { id: "microsoft-365", title: "Microsoft 365", price: 9.99, description: "Office + 1TB storage", logoUrl: devLogo("microsoft.com"), brandColor: "#D83B01" },
  { id: "amazon", title: "Amazon Gift Card", price: 25, description: "Shop millions of items", logoUrl: devLogo("amazon.com"), brandColor: "#FF9900" },
  { id: "uber", title: "Uber Gift Card", price: 15, description: "Rides & Uber Eats", logoUrl: devLogo("uber.com"), brandColor: "#5B5B5B", logoMode: "white" },
];

const formatPrice = (n: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);

function Icon({ p, size }: { p: SubscriptionProduct; size: number }) {
  const [failed, setFailed] = useState(false);
  return p.logoUrl && !failed ? (
    <img
      src={p.logoUrl}
      alt=""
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
      onClick={() => onSelect?.(p)}
      aria-label={`${p.title}, ${formatPrice(p.price)}`}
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
        <span style={s.price}>{formatPrice(p.price)}</span>
      </span>
    </button>
  );
}

export default function SubscriptionCards({
  products = SAMPLE_PRODUCTS,
  onSelect,
}: {
  products?: SubscriptionProduct[];
  onSelect?: (p: SubscriptionProduct) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const featured = products.filter((p) => p.featured).slice(0, 4);
  const visible = showAll ? products : featured.length === 4 ? featured : products.slice(0, 4);

  return (
    <section style={s.section}>
      <style>{css}</style>
      <div style={s.header}>
        <h2 style={s.h2}>Gift cards &amp; subscriptions</h2>
        <button style={s.seeAll} onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show less" : "See all"}
        </button>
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
