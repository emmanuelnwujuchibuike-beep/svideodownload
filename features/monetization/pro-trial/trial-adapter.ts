/**
 * The two actions the trial screens take (Phase 4C — wired).
 *
 *   · startProTrial  → POST /api/trial/start. The server decides everything (who, whether, how much, which key) and
 *                      answers Paystack's own secure page; the card and any bank check (3-D Secure, OTP) happen there.
 *                      Card details never touch Frenzsave. The member returns to /account/plan, where the server
 *                      verifies the reference — only that verification makes them Pro.
 *   · cancelProTrial → POST /api/trial/cancel. Stops the conversion charge; Pro stays to the trial end.
 *
 * Neither ever reports success it did not receive from the server: no payment is simulated.
 */
export type StartTrialResult = { kind: "redirect"; url: string } | { kind: "failed"; message: string } | { kind: "unavailable" };
export type CancelTrialResult = { kind: "cancelled"; endsAt: string } | { kind: "failed"; message: string } | { kind: "unavailable" };

export async function startProTrial(): Promise<StartTrialResult> {
  rememberDeviceZone();
  const res = await fetch("/api/trial/start", { method: "POST" }).catch(() => null);
  if (!res) return { kind: "failed", message: "Network error. Nothing was charged. Please try again." };
  const j = (await res.json().catch(() => null)) as { url?: string; error?: string; reason?: string; login?: boolean } | null;
  if (res.ok && typeof j?.url === "string" && j.url.startsWith("https://")) return { kind: "redirect", url: j.url };
  if (res.status === 401 && j?.login) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    return { kind: "unavailable" };
  }
  if (j?.reason === "not_available" || j?.reason === "disabled") return { kind: "unavailable" };
  return { kind: "failed", message: j?.error ?? "Couldn't start the card check. Nothing was charged." };
}

export async function cancelProTrial(): Promise<CancelTrialResult> {
  const res = await fetch("/api/trial/cancel", { method: "POST" }).catch(() => null);
  if (!res) return { kind: "failed", message: "Network error. Nothing changed." };
  const j = (await res.json().catch(() => null)) as { ok?: boolean; endsAt?: string; error?: string } | null;
  if (res.ok && j?.ok && typeof j.endsAt === "string") return { kind: "cancelled", endsAt: j.endsAt };
  return { kind: "failed", message: j?.error ?? "Couldn't cancel just now. Nothing changed." };
}import { rememberDeviceZone } from "@/lib/geo/remember-device-zone";

