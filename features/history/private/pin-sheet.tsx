"use client";

import { Delete, KeyRound, Lock, Mail } from "lucide-react";
import { useEffect, useState } from "react";

import { GlassSheetShell } from "@/features/ui/glass-sheet-shell";
import { haptic } from "@/lib/motion/haptics";
import { playSound } from "@/lib/notifications/sound-fx";
import { cn } from "@/lib/utils";

import { privateAction } from "./client";

/**
 * The Private History PIN screen (owner 2026-12-15): create (enter + confirm), unlock, change (current, new, confirm)
 * and Forgot PIN (an emailed code, then a new PIN). 4 to 6 digits on a keypad; every check is the server's — the
 * browser never holds a PIN after it is sent. Light: no animation library, one sheet, nothing at rest.
 */

export type PinMode = "create" | "unlock" | "change" | "forgot";

type Step = { prompt: string; field: "pin" | "confirm" | "current" | "next" | "code"; max: number; min: number };

/*
  4 DIGITS, CONFIRMED ON THE FOURTH (owner 2026-12-16: "make the pin auto confirm after the fourth digit so users don't
  have to manually click confirm"). Every new PIN is exactly 4 digits, and each step moves on the moment it is full (the
  effect below). A PIN made before this (the server still takes 4 to 6) is typed after "PIN longer than 4 digits?",
  which turns that one step back to 4-6 with Continue — the server never says a PIN's length, so the sheet can't know it.
*/
const STEPS: Record<PinMode, Step[]> = {
  create: [
    { prompt: "Create a 4-digit Private PIN", field: "pin", min: 4, max: 4 },
    { prompt: "Enter the same PIN again", field: "confirm", min: 4, max: 4 },
  ],
  unlock: [{ prompt: "Enter your Private PIN", field: "pin", min: 4, max: 4 }],
  change: [
    { prompt: "Enter your current PIN", field: "current", min: 4, max: 4 },
    { prompt: "Choose a new 4-digit PIN", field: "next", min: 4, max: 4 },
    { prompt: "Enter the new PIN again", field: "confirm", min: 4, max: 4 },
  ],
  forgot: [
    { prompt: "Enter the 8-digit code we emailed you", field: "code", min: 8, max: 8 },
    { prompt: "Choose a new 4-digit PIN", field: "next", min: 4, max: 4 },
    { prompt: "Enter the new PIN again", field: "confirm", min: 4, max: 4 },
  ],
};

/** The steps that type an EXISTING PIN — the only ones a longer, older PIN can need. */
const OLD_PIN_FIELDS = new Set<Step["field"]>(["pin", "current"]);

const TITLES: Record<PinMode, string> = { create: "Private PIN", unlock: "Private History", change: "Change PIN", forgot: "Reset PIN" };

function tap() {
  haptic("light");
  playSound("tap");
}

export function PinSheet({ open, mode, onClose, onDone, onForgot, container }: { open: boolean; mode: PinMode; onClose: () => void; onDone: (mode: PinMode) => void; onForgot?: () => void; container?: Element | null }) {
  const [step, setStep] = useState(0);
  const [entry, setEntry] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // an older 5- or 6-digit PIN: this step takes up to 6 and waits for Continue
  const [longer, setLonger] = useState(false);

  // a fresh sheet every time it opens (nothing typed survives a close)
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setEntry("");
    setValues({});
    setError(null);
    setBusy(false);
    setSent(false);
    setLonger(false);
  }, [open, mode]);

  // Forgot PIN: the code is emailed as the sheet opens
  useEffect(() => {
    if (!open || mode !== "forgot" || sent) return;
    setSent(true);
    void privateAction("reset_request").then((r) => {
      if (!r.ok) setError(r.error);
    });
  }, [open, mode, sent]);

  const steps = STEPS[mode];
  const base = steps[Math.min(step, steps.length - 1)]!;
  const oldPinStep = mode !== "create" && OLD_PIN_FIELDS.has(base.field);
  const s: Step = oldPinStep && longer ? { ...base, max: 6 } : base;

  const submit = async (all: Record<string, string>) => {
    setBusy(true);
    setError(null);
    const r =
      mode === "create"
        ? await privateAction("set_pin", { pin: all.pin, confirm: all.confirm })
        : mode === "unlock"
          ? await privateAction("unlock", { pin: all.pin })
          : mode === "change"
            ? await privateAction("change_pin", { current: all.current, next: all.next, confirm: all.confirm })
            : await privateAction("reset_complete", { code: all.code, next: all.next, confirm: all.confirm });
    setBusy(false);
    if (r.ok) {
      haptic("medium");
      onDone(mode);
      return;
    }
    haptic("selection");
    setError(r.error);
    // a wrong current PIN / code / unlock: start again from the first step
    setStep(0);
    setEntry("");
    setValues({});
  };

  const next = () => {
    if (busy || entry.length < s.min) return;
    const all = { ...values, [s.field]: entry };
    if (s.field === "confirm" && all.confirm !== (mode === "create" ? all.pin : all.next)) {
      haptic("selection");
      setError("The two PINs don't match. Try again.");
      setStep(mode === "create" ? 0 : 1);
      setEntry("");
      setValues(mode === "create" ? {} : { ...values, next: "" });
      return;
    }
    setValues(all);
    setEntry("");
    setError(null);
    if (step + 1 < steps.length) setStep(step + 1);
    else void submit(all);
  };

  const press = (d: string) => {
    if (busy) return;
    tap();
    setError(null);
    setEntry((e) => (e.length < s.max ? e + d : e));
  };

  // a full-length PIN or code moves on by itself; a shorter one waits for Continue
  useEffect(() => {
    if (open && entry.length === s.max) next();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a new digit
  }, [entry]);

  // the hardware keyboard too
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") setEntry((v) => v.slice(0, -1));
      else if (e.key === "Enter") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <GlassSheetShell open={open} onClose={() => !busy && onClose()} title={TITLES[mode]} fitContent defaultHeightVh={86} container={container}>
      <div className="frenz-ui flex flex-col items-center px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-2">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-frenz-violet/10 text-frenz-violet">
          {mode === "forgot" ? <Mail size={22} aria-hidden /> : mode === "change" ? <KeyRound size={22} aria-hidden /> : <Lock size={22} aria-hidden />}
        </span>
        <p className="mt-3 text-center text-[15px] font-semibold text-frenz-ink" aria-live="polite">
          {s.prompt}
        </p>
        {mode === "forgot" && step === 0 ? <p className="mt-1 text-center text-[13px] text-frenz-muted">Sent to your account&apos;s confirmed email. Your private items stay safe.</p> : null}

        {/* the dots: one per digit typed, the shortest allowed length always drawn */}
        <div className="mt-5 flex h-4 items-center gap-3" aria-label={`${entry.length} digits entered`}>
          {Array.from({ length: Math.max(s.min, entry.length) }, (_, i) => (
            <span key={i} className={cn("h-3.5 w-3.5 rounded-full border-2 transition-colors", i < entry.length ? "border-frenz-violet bg-frenz-violet" : "border-frenz-line bg-transparent")} />
          ))}
        </div>

        {oldPinStep && !longer ? (
          <button type="button" onClick={() => { tap(); setLonger(true); }} className="mt-2 min-h-9 text-[12.5px] font-medium text-frenz-muted underline-offset-2 active:underline">
            PIN longer than 4 digits?
          </button>
        ) : null}

        <p role="alert" className="mt-3 min-h-5 text-center text-[13px] font-medium text-red-600 dark:text-red-400">
          {error ?? ""}
        </p>

        <div className="mt-2 grid w-full max-w-[300px] grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <Key key={d} onClick={() => press(d)} disabled={busy}>
              {d}
            </Key>
          ))}
          {/* a fixed-length step confirms itself on its last digit — Continue only for an older, longer PIN */}
          {s.max > s.min ? (
            <button
              type="button"
              onClick={() => { tap(); next(); }}
              disabled={busy || entry.length < s.min || entry.length === s.max}
              className="flex h-16 items-center justify-center rounded-2xl text-[14px] font-bold text-frenz-violet outline-none transition active:scale-95 disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-frenz-blue"
            >
              Continue
            </button>
          ) : (
            <span aria-hidden />
          )}
          <Key onClick={() => press("0")} disabled={busy}>
            0
          </Key>
          <button
            type="button"
            aria-label="Delete last digit"
            onClick={() => { tap(); setEntry((v) => v.slice(0, -1)); }}
            disabled={busy || entry.length === 0}
            className="flex h-16 items-center justify-center rounded-2xl text-frenz-ink outline-none transition active:scale-95 disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-frenz-blue"
          >
            <Delete size={24} aria-hidden />
          </button>
        </div>

        {mode === "unlock" && onForgot ? (
          <button type="button" onClick={() => { tap(); onForgot(); }} className="mt-4 min-h-11 text-[14px] font-semibold text-frenz-violet">
            Forgot PIN?
          </button>
        ) : null}
        {busy ? <p className="mt-2 text-[13px] text-frenz-muted">Checking…</p> : null}
      </div>
    </GlassSheetShell>
  );
}

function Key({ children, onClick, disabled }: { children: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-16 items-center justify-center rounded-2xl bg-frenz-fill text-[26px] font-semibold text-frenz-ink outline-none transition active:scale-95 active:bg-frenz-line disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-frenz-blue"
    >
      {children}
    </button>
  );
}
