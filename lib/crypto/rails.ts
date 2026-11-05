/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  STABLECOIN RAILS — which coin on which chain, and what a valid address / transaction looks like (pure)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-11-03: members anywhere can fund their Frenz Coin wallet with a stablecoin, and withdraw to one; an admin
 * checks every transfer by hand (no crypto processor is connected). Only DOLLAR stablecoins: 1 USDT / USDC is credited as
 * $1.00 (1 FC), so no exchange rate is ever involved. The list is fixed here (the explorer link and the formats are
 * code); the admin only switches rails on and sets OUR receiving address for each (Admin → Frenz Coin → Crypto).
 *
 * The chain names match the database checks in 0319 (`crypto_deposit_claims_chain_chk`). A transaction hash is stored
 * NORMALISED (`normalizeTxHash`), so the same transaction typed with or without 0x, in upper or lower case, is one value
 * and the unique index catches a second claim on it.
 */

export type CryptoChain = "TRON" | "BSC" | "ETH" | "POLYGON" | "SOL";
export type CryptoAsset = "USDT" | "USDC";

export interface CryptoRail {
  id: string;
  asset: CryptoAsset;
  chain: CryptoChain;
  /** what members see, e.g. "USDT · TRON (TRC20)" */
  label: string;
  /** the network name exchanges show at withdrawal — the one the member must pick */
  networkName: string;
  /** a link to look a transaction up (the admin's check); `{tx}` is replaced by the stored hash */
  explorerTx: string;
  explorerAddress: string;
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const EVM_TX = /^(0x)?[0-9a-fA-F]{64}$/;
const TRON_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const HEX64 = /^(0x)?[0-9a-fA-F]{64}$/;
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOL_TX = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export const CRYPTO_RAILS: readonly CryptoRail[] = [
  { id: "usdt_trc20", asset: "USDT", chain: "TRON", label: "USDT · TRON (TRC20)", networkName: "TRON (TRC20)", explorerTx: "https://tronscan.org/#/transaction/{tx}", explorerAddress: "https://tronscan.org/#/address/{address}" },
  { id: "usdt_bep20", asset: "USDT", chain: "BSC", label: "USDT · BNB Smart Chain (BEP20)", networkName: "BNB Smart Chain (BEP20)", explorerTx: "https://bscscan.com/tx/0x{tx}", explorerAddress: "https://bscscan.com/address/{address}" },
  { id: "usdc_bep20", asset: "USDC", chain: "BSC", label: "USDC · BNB Smart Chain (BEP20)", networkName: "BNB Smart Chain (BEP20)", explorerTx: "https://bscscan.com/tx/0x{tx}", explorerAddress: "https://bscscan.com/address/{address}" },
  { id: "usdt_polygon", asset: "USDT", chain: "POLYGON", label: "USDT · Polygon", networkName: "Polygon (POS)", explorerTx: "https://polygonscan.com/tx/0x{tx}", explorerAddress: "https://polygonscan.com/address/{address}" },
  { id: "usdc_polygon", asset: "USDC", chain: "POLYGON", label: "USDC · Polygon", networkName: "Polygon (POS)", explorerTx: "https://polygonscan.com/tx/0x{tx}", explorerAddress: "https://polygonscan.com/address/{address}" },
  { id: "usdc_sol", asset: "USDC", chain: "SOL", label: "USDC · Solana", networkName: "Solana (SOL)", explorerTx: "https://solscan.io/tx/{tx}", explorerAddress: "https://solscan.io/account/{address}" },
  { id: "usdt_erc20", asset: "USDT", chain: "ETH", label: "USDT · Ethereum (ERC20)", networkName: "Ethereum (ERC20)", explorerTx: "https://etherscan.io/tx/0x{tx}", explorerAddress: "https://etherscan.io/address/{address}" },
  { id: "usdc_erc20", asset: "USDC", chain: "ETH", label: "USDC · Ethereum (ERC20)", networkName: "Ethereum (ERC20)", explorerTx: "https://etherscan.io/tx/0x{tx}", explorerAddress: "https://etherscan.io/address/{address}" },
];

export type CryptoRailId = (typeof CRYPTO_RAILS)[number]["id"];
export const CRYPTO_RAIL_IDS: readonly string[] = CRYPTO_RAILS.map((r) => r.id);

export const cryptoRail = (id: unknown): CryptoRail | null => CRYPTO_RAILS.find((r) => r.id === id) ?? null;

/** A receiving address valid on the rail's chain (format only — the chain itself is the final word). */
export function isValidCryptoAddress(chain: CryptoChain, address: unknown): address is string {
  if (typeof address !== "string") return false;
  const a = address.trim();
  if (chain === "TRON") return TRON_ADDRESS.test(a);
  if (chain === "SOL") return SOL_ADDRESS.test(a);
  return EVM_ADDRESS.test(a);
}

/**
 * The transaction hash as stored: EVM and TRON hashes are 64 hex characters, lower-cased, without 0x (so "0xAB…" and
 * "ab…" are the same transaction); a Solana signature is base58 and case-sensitive, kept as typed. Null = not a hash
 * for that chain.
 */
export function normalizeTxHash(chain: CryptoChain, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (chain === "SOL") return SOL_TX.test(t) ? t : null;
  if (!(chain === "TRON" ? HEX64 : EVM_TX).test(t)) return null;
  return t.replace(/^0x/i, "").toLowerCase();
}

export const explorerTxUrl = (rail: CryptoRail, tx: string) => rail.explorerTx.replace("{tx}", encodeURIComponent(tx));
export const explorerAddressUrl = (rail: CryptoRail, address: string) => rail.explorerAddress.replace("{address}", encodeURIComponent(address));

/* ── the admin's settings (frenzCoin.crypto) ───────────────────────────────────────────────────────────────────── */

export interface CryptoRailSetting {
  /** OUR receiving address on this rail ("" = not set: the rail can't take deposits) */
  address: string;
  deposits: boolean;
  withdrawals: boolean;
}

export interface CoinCryptoConfig {
  /** members may fund the wallet in stablecoins (the Frenz Coin and deposit switches must be on too) */
  deposits: boolean;
  /** members may withdraw to a stablecoin address (the Frenz Coin and withdrawal switches must be on too) */
  withdrawals: boolean;
  /** how long a member has to send and submit their transaction before an unpaid deposit closes (1–168 hours) */
  expiryHours: number;
  rails: Record<string, CryptoRailSetting>;
}

export const CRYPTO_DEFAULTS: CoinCryptoConfig = {
  deposits: false,
  withdrawals: false,
  expiryHours: 24,
  rails: Object.fromEntries(CRYPTO_RAILS.map((r) => [r.id, { address: "", deposits: false, withdrawals: false }])),
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Cleans the saved section: unknown rails dropped, an address invalid for its chain blanked (never stored half-right). */
export function normalizeCryptoConfig(raw: unknown): CoinCryptoConfig {
  const r = isRecord(raw) ? raw : {};
  const rails = isRecord(r.rails) ? r.rails : {};
  const expiry = typeof r.expiryHours === "number" && Number.isFinite(r.expiryHours) ? Math.min(168, Math.max(1, Math.round(r.expiryHours))) : CRYPTO_DEFAULTS.expiryHours;
  return {
    deposits: r.deposits === true,
    withdrawals: r.withdrawals === true,
    expiryHours: expiry,
    rails: Object.fromEntries(
      CRYPTO_RAILS.map((rail) => {
        const s = isRecord(rails[rail.id]) ? (rails[rail.id] as Record<string, unknown>) : {};
        const address = typeof s.address === "string" && isValidCryptoAddress(rail.chain, s.address) ? s.address.trim() : "";
        return [rail.id, { address, deposits: s.deposits === true && address !== "", withdrawals: s.withdrawals === true }];
      }),
    ),
  };
}

/** Rails a member may deposit on right now: switched on with an address. Order: the list above. */
export function depositRails(c: CoinCryptoConfig): CryptoRail[] {
  if (!c.deposits) return [];
  return CRYPTO_RAILS.filter((r) => c.rails[r.id]?.deposits && c.rails[r.id]?.address);
}

/** Rails a member may withdraw to right now. */
export function withdrawalRails(c: CoinCryptoConfig): CryptoRail[] {
  if (!c.withdrawals) return [];
  return CRYPTO_RAILS.filter((r) => c.rails[r.id]?.withdrawals);
}
