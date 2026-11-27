"use client";

/**
 * The device a batch of analytics events came from (owner, 2026-11-27: "all device ID and IP, and location, network
 * and all device details" on the admin people pages, and banning for everyone). track_events (0329) stores it in
 * visitor_devices with the network address and browser it reads from the request itself.
 *
 * ── Cost, because nothing may make a phone slower or warmer ─────────────────
 * The signals (lib/security/device-signals.ts — the same ones the rating ban uses) take one canvas and one WebGL
 * read. They are computed ONCE PER SESSION, in idle time after the page has loaded, and kept in sessionStorage, so
 * every later page and batch reuses them without touching the GPU again. The module itself is loaded on demand.
 * The network line is read fresh each batch (a property read, no work).
 */

export interface DeviceCtx {
  device_id: string | null;
  fingerprint: string | null;
  details: Record<string, unknown>;
  network: Record<string, unknown> | null;
}

const KEY = "frenz:devctx:v1";

type Stable = Omit<DeviceCtx, "network">;
let stable: Stable | null = null;
let computing: Promise<void> | null = null;

/** navigator.connection, where the browser offers it (Chromium, Android) — iOS Safari does not. */
export function networkInfo(): Record<string, unknown> | null {
  try {
    const c = (navigator as Navigator & { connection?: { effectiveType?: string; type?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
    if (!c) return navigator.onLine === false ? { online: false } : null;
    return {
      effectiveType: c.effectiveType ?? null,
      type: c.type ?? null,
      downlinkMbps: typeof c.downlink === "number" ? c.downlink : null,
      rttMs: typeof c.rtt === "number" ? c.rtt : null,
      saveData: c.saveData === true,
    };
  } catch {
    return null;
  }
}

function fromSession(): Stable | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Stable;
    return v && typeof v === "object" && v.details ? v : null;
  } catch {
    return null;
  }
}

function idle(): Promise<void> {
  return new Promise((resolve) => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(() => resolve(), { timeout: 4000 });
    else setTimeout(resolve, 200);
  });
}

/** Start working the signals out (idle, once per session). Never throws. */
export function primeDeviceCtx(): Promise<void> {
  if (stable) return Promise.resolve();
  stable = fromSession();
  if (stable) return Promise.resolve();
  computing ??= (async () => {
    try {
      await idle();
      const { deviceSignals } = await import("@/lib/security/device-signals");
      const s = await deviceSignals();
      stable = { device_id: s.deviceId, fingerprint: s.fingerprint, details: { ...s.details } };
      try {
        sessionStorage.setItem(KEY, JSON.stringify(stable));
      } catch {
        /* storage blocked — worked out again next page, still once per page */
      }
    } catch {
      /* no signals: the batch still records the network address and browser server-side */
    } finally {
      computing = null;
    }
  })();
  return computing;
}

/** What this batch carries — null until the signals exist (the address and browser are still recorded server-side). */
export function deviceCtx(): DeviceCtx | null {
  if (!stable) return null;
  return { ...stable, network: networkInfo() };
}
