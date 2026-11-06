"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { turnstileMessage, type TurnstileAction, type TurnstileProblem } from "@/lib/security/turnstile-shared";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  Cloudflare Turnstile — the browser half (owner, 2026-11-06)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * `useTurnstile(action)` gives a form an invisible "are you a person?" check. Most people never see anything: Cloudflare
 * decides in the background in about a second. Only a visitor it is unsure about is shown a box to tick. The form asks
 * for a token when it submits (`withToken`), the token goes with the request, and the server or Supabase checks it
 * (lib/security/turnstile.ts explains who checks which).
 *
 * ── Costs nothing until it is needed ──────────────────────────────────────
 *
 * Cloudflare's script is fetched only when the widget's slot is on screen: the email step of /login, the admin forms.
 * The landing page, the downloader and the first choice screen of /login never load it. No timers or animation of ours.
 *
 * ── Off without a site key ────────────────────────────────────────────────
 *
 * With no NEXT_PUBLIC_TURNSTILE_SITE_KEY the slot renders nothing and `withToken` passes `undefined`, so every form
 * behaves exactly as it did before. That is what makes the rollout safe.
 *
 * ── Single use ────────────────────────────────────────────────────────────
 *
 * A token can be checked once. `withToken` hands one out and, when the request has finished, resets the widget so the
 * next attempt (a wrong password, "Resend code") already has a fresh one coming.
 */

const SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** How long a submit waits for Cloudflare before saying so. A real person usually has a token long before they submit. */
const WAIT_MS = 20_000;

export const TURNSTILE_ON = SITE_KEY.length > 0;

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string | null | undefined;
  reset(id: string): void;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** Thrown by `withToken` when there is no token to send. Its message is written for the visitor. */
export class TurnstileError extends Error {
  constructor(readonly problem: TurnstileProblem) {
    super(turnstileMessage(problem));
    this.name = "TurnstileError";
  }
}

let loading: Promise<TurnstileApi> | null = null;

/** Cloudflare's script, once per page. A failed load (a blocker, no network) can be tried again by the next widget. */
function loadApi(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_URL;
    s.async = true;
    s.defer = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("blocked")));
    s.onerror = () => {
      loading = null;
      s.remove();
      reject(new Error("blocked"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

type Waiter = (token: string | null, problem?: TurnstileProblem) => void;

export interface Turnstile {
  /** Where the widget goes. Nothing when Turnstile is off; an empty line until Cloudflare wants an interaction. */
  slot: ReactNode;
  /**
   * Run `send` with a token (`undefined` when Turnstile is off), then reset the widget for the next attempt. Throws a
   * TurnstileError, whose message is for the visitor, when no token can be had.
   */
  withToken<T>(send: (token: string | undefined) => Promise<T>): Promise<T>;
}

export function useTurnstile(action: TurnstileAction): Turnstile {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [interactive, setInteractive] = useState(false);
  const id = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const problem = useRef<TurnstileProblem | null>(null);
  const waiters = useRef(new Set<Waiter>());

  const settle = (t: string | null, p?: TurnstileProblem) => {
    const all = [...waiters.current];
    waiters.current.clear();
    for (const w of all) w(t, p);
  };

  useEffect(() => {
    if (!TURNSTILE_ON || !el) return;
    let alive = true;
    let api: TurnstileApi | null = null;
    loadApi()
      .then((a) => {
        if (!alive) return;
        api = a;
        id.current =
          a.render(el, {
            sitekey: SITE_KEY,
            action,
            theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
            // invisible unless Cloudflare needs the visitor to tick the box
            appearance: "interaction-only",
            size: "flexible",
            language: "auto",
            "refresh-expired": "auto",
            retry: "auto",
            // our forms send the token themselves: no hidden input inside them
            "response-field": false,
            callback: (t: string) => {
              problem.current = null;
              if (waiters.current.size) settle(t);
              else token.current = t;
            },
            "expired-callback": () => {
              token.current = null;
            },
            "timeout-callback": () => {
              token.current = null;
            },
            // Cloudflare retries by itself. A submit waiting meanwhile keeps waiting, up to WAIT_MS.
            "error-callback": () => {
              token.current = null;
              problem.current = "failed";
            },
            "unsupported-callback": () => {
              problem.current = "unsupported";
              settle(null, "unsupported");
            },
            "before-interactive-callback": () => setInteractive(true),
            "after-interactive-callback": () => setInteractive(false),
          }) ?? null;
      })
      .catch(() => {
        if (!alive) return;
        problem.current = "blocked";
        settle(null, "blocked");
      });
    return () => {
      alive = false;
      if (api && id.current) {
        try {
          api.remove(id.current);
        } catch {
          /* already gone with its element */
        }
      }
      id.current = null;
      token.current = null;
      setInteractive(false);
    };
  }, [el, action]);

  const take = useCallback((): Promise<string> => {
    if (token.current) {
      const t = token.current;
      token.current = null;
      return Promise.resolve(t);
    }
    if (problem.current === "blocked" || problem.current === "unsupported") return Promise.reject(new TurnstileError(problem.current));
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.current.delete(waiter);
        reject(new TurnstileError(problem.current === "failed" ? "failed" : "timeout"));
      }, WAIT_MS);
      const waiter: Waiter = (t, p) => {
        clearTimeout(timer);
        if (t) resolve(t);
        else reject(new TurnstileError(p ?? "failed"));
      };
      waiters.current.add(waiter);
    });
  }, []);

  const reset = useCallback(() => {
    token.current = null;
    if (id.current && window.turnstile) {
      try {
        window.turnstile.reset(id.current);
      } catch {
        /* the next render starts a fresh one */
      }
    }
  }, []);

  const withToken = useCallback(
    async <T,>(send: (t: string | undefined) => Promise<T>): Promise<T> => {
      if (!TURNSTILE_ON) return send(undefined);
      const t = await take();
      try {
        return await send(t);
      } finally {
        // spent, whatever the answer: start the next one now
        reset();
      }
    },
    [take, reset],
  );

  const slot = useMemo(
    () => (TURNSTILE_ON ? <div ref={setEl} className={interactive ? "mt-3 flex min-h-[65px] justify-center" : "flex justify-center"} /> : null),
    [interactive],
  );

  return { slot, withToken };
}
