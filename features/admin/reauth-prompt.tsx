"use client";

import { Loader2, ShieldAlert } from "lucide-react";
import { useState } from "react";

import { Portal } from "@/components/ui/portal";
import { TurnstileError, useTurnstile } from "@/features/auth/turnstile";
import { cn } from "@/lib/utils";

/**
 * The password prompt raised by useSensitiveAction().
 *
 * Split into its OWN module so it can be dynamically imported: it renders only
 * when the server answers REAUTH_REQUIRED, which is rare, and the admin route
 * is at its weight ceiling. Keeping it in the hook module put the modal, its
 * icons and the portal in the initial /admin bundle for every operator who
 * never triggers it. Same reasoning as the install modal and the Multi-Link
 * panel elsewhere in this codebase.
 */
export function ReauthPrompt({ onDone }: { onDone: (ok: boolean) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Cloudflare Turnstile (2026-11-06): checked by /api/admin/auth/reauth
  const human = useTurnstile("admin_reauth");
  const [error, setError] = useState<string | null>(null);
  /*
    Forgot the password (owner, 2026-10-23: "make to be able to reset my admin password from dashboard and they
    send a code to my admin email"): a six-digit code to the account's own email, then the code + a new password.
    Success also counts as re-authenticated, so the action that asked goes straight through.
  */
  const [mode, setMode] = useState<"password" | "code">("password");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [next, setNext] = useState("");

  const post = async (
    url: string,
    body: unknown,
  ): Promise<{ ok: boolean; data: { error?: string; sentTo?: string } }> => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    return {
      ok: res.ok,
      data: (await res.json().catch(() => ({}))) as {
        error?: string;
        sentTo?: string;
      },
    };
  };

  const sendCode = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { ok, data } = await post("/api/admin/auth/password-code", {});
      if (ok) {
        setMode("code");
        setSentTo(data.sentTo ?? "your admin email");
      } else setError(data.error ?? "Could not send the code.");
    } catch {
      setError("Could not reach the server.");
    }
    setBusy(false);
  };

  const resetWithCode = async () => {
    if (busy || code.length !== 6 || !next) return;
    setBusy(true);
    setError(null);
    try {
      const { ok, data } = await post("/api/admin/auth/password-code/verify", {
        code,
        password: next,
      });
      if (ok) {
        setCode("");
        setNext("");
        onDone(true);
        return;
      }
      setError(data.error ?? "Could not change the password.");
    } catch {
      setError("Could not reach the server.");
    }
    setBusy(false);
  };

  const submit = async () => {
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const res = await human.withToken((turnstileToken) =>
        fetch("/api/admin/auth/reauth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ password, turnstileToken }),
        }),
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Incorrect password.");
        setBusy(false);
        return;
      }
      // Cleared before the promise resolves, so it never outlives the prompt.
      setPassword("");
      onDone(true);
    } catch (e) {
      setError(e instanceof TurnstileError ? e.message : "Could not reach the server.");
      setBusy(false);
    }
  };

  /*
    🔴 PORTALLED. A `fixed` overlay resolves against the nearest ancestor
    carrying a transform/filter/backdrop-filter, and the admin shell has several
    — this is the clipped-overlay bug this project has hit three times. See
    components/ui/portal.tsx.
  */
  return (
    <Portal>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirm your password"
        className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4"
      >
        <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-5 shadow-2xl">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <ShieldAlert className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold text-[15px]">
                {mode === "code"
                  ? "Set a new password"
                  : "Confirm your password"}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {mode === "code"
                  ? `We sent a 6-digit code to ${sentTo}. It expires in 10 minutes.`
                  : "This action changes sensitive settings."}
              </p>
            </div>
          </div>

          {mode === "code" ? (
            <>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/D/g, "").slice(0, 6))
                }
                disabled={busy}
                aria-label="Code from the email"
                placeholder="6-digit code"
                className="mt-4 h-12 w-full rounded-xl bg-background px-3.5 text-center font-mono text-lg tracking-[0.4em] outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary disabled:opacity-60"
              />
              <input
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void resetWithCode()}
                disabled={busy}
                aria-label="New password"
                placeholder="New password (12+ characters)"
                className="mt-2 h-12 w-full rounded-xl bg-background px-3.5 text-base outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void sendCode()}
                disabled={busy}
                className="mt-2 text-sm font-semibold text-primary disabled:opacity-60"
              >
                Send a new code
              </button>
            </>
          ) : (
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submit()}
              disabled={busy}
              aria-label="Password"
              className="mt-4 h-12 w-full rounded-xl bg-background px-3.5 text-base outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary disabled:opacity-60"
            />
          )}
          {mode === "password" ? (
            <button
              type="button"
              onClick={() => void sendCode()}
              disabled={busy}
              className="mt-2 text-sm font-semibold text-primary disabled:opacity-60"
            >
              Forgot password? Email me a code
            </button>
          ) : null}

          {mode === "password" ? human.slot : null}

          {error ? (
            <p
              role="alert"
              className="mt-2 text-sm font-medium text-rose-600 dark:text-rose-400"
            >
              {error}
            </p>
          ) : null}

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => onDone(false)}
              className="h-11 flex-1 rounded-xl border border-border bg-background text-sm font-semibold transition hover:bg-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                void (mode === "code" ? resetWithCode() : submit())
              }
              disabled={
                busy ||
                (mode === "code" ? code.length !== 6 || !next : !password)
              }
              className={cn(
                "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-sm font-semibold text-white transition disabled:opacity-60",
              )}
            >
              {busy ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : null}
              {mode === "code" ? "Change password" : "Confirm"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
