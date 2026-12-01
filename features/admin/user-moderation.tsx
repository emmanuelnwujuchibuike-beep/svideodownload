"use client";

import { Ban, EyeOff, Eye, Loader2, RotateCcw, Search, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { profilePath } from "@/lib/social/profile-url";

interface AdminUser {
  id: string;
  handle: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_verified: boolean;
  is_suspended: boolean;
  is_hidden: boolean;
  created_at: string;
  /** 0261: the member's age answer — never a date of birth */
  age?: { status: "adult" | "minor" | "none"; eligibleOn: string | null };
}

const ageText = (a: AdminUser["age"]) =>
  !a || a.status === "none" ? "age not confirmed" : a.status === "adult" ? "confirmed 18+" : `under 18${a.eligibleOn ? ` until ${a.eligibleOn}` : ""}`;

/**
 * Hide any account from people it isn't friends with (owner, 2026-07-16: "make
 * admin can hide a users account ... for security reasons", refined the same
 * day to "can interact, post, chat and everything, but to only people they are
 * already friends with").
 *
 * A hide is NOT a suspension and this panel must never imply it is. It writes
 * `is_hidden` (migration 0082): the account keeps every ability — posting,
 * commenting, reacting, chatting — and simply stops existing for strangers. The
 * report queue's Suspend action still writes `is_suspended`, a full lockout,
 * and stays a separate, stronger thing.
 *
 * The write still goes through the audited `moderate()` path so there is one
 * write path and one audit trail, not two.
 */
export function UserModeration() {
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Guards against a slow early request landing after a faster later one and
  // repainting the list with stale results for a query the admin has already
  // moved on from.
  const reqSeq = useRef(0);

  const search = useCallback(async (term: string) => {
    const seq = ++reqSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users?q=${encodeURIComponent(term)}`);
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { users: AdminUser[] };
      if (seq === reqSeq.current) setUsers(data.users);
    } catch {
      if (seq === reqSeq.current) setError("Couldn't load accounts.");
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, []);

  // Debounced: this hits the DB on every keystroke otherwise.
  useEffect(() => {
    const t = setTimeout(() => void search(q), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, search]);

  const toggleHidden = async (u: AdminUser) => {
    const hiding = !u.is_hidden;
    if (
      hiding &&
      // Says what a hide ACTUALLY does. It used to promise "invisible across the
      // whole app", which stopped being true in 0082 — an admin acting on a
      // security report has to know the account can still reach its friends.
      !window.confirm(
        `Hide @${u.handle} from everyone they aren't friends with?\n\nTheir profile, posts and stories stop being visible to strangers, and they disappear from search and discovery.\n\nThey keep chatting, posting and commenting normally with their existing friends — this is not a suspension. Reversible at any time.`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    try {
      const res = await fetch("/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType: "user", targetId: u.id, action: hiding ? "hide" : "unhide" }),
      });
      if (!res.ok) throw new Error();
      // Patch in place rather than router.refresh(): this panel owns its own
      // data (it's client-fetched), and refresh() would additionally blow away
      // the whole client Router Cache for every other route — the exact cause
      // of "Home reloads on every entry" fixed elsewhere today.
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_hidden: hiding } : x)));
    } catch {
      setError("That change didn't save.");
    } finally {
      setBusyId(null);
    }
  };

  /*
    ═══════════════════════════════════════════════════════════════════════
     BAN — the community-guidelines lockout (owner, 2026-08-30)
    ═══════════════════════════════════════════════════════════════════════

    "put a way in admin dashboard where I can banned users from using the app
    for violating community guidelines."

    ── Deliberately NOT a new mechanism ─────────────────────────────────────

    `is_suspended` — a full lockout — already existed, and `moderate()` already
    implements `suspend`/`unsuspend` behind the admin guard with an audit trail.
    What did not exist was any way to REACH it without a report: the only
    Suspend button in the product lives in the report queue, so an account could
    only be banned if somebody had reported it first. An admin who spots a
    violation themselves had nowhere to go.

    So this is the missing entry point, wired to the proven path. No new
    privilege, no second write path, no second audit trail — the same
    `/api/admin/moderation` call the queue makes.

    ── Why the confirmation spells out the consequence ──────────────────────

    A ban is the most severe action in this admin and it is one tap away from a
    hide, which is explicitly NOT a punishment. The two must never be confused,
    so the dialog names exactly what a ban does and what it does not.
  */
  const toggleBanned = async (u: AdminUser) => {
    const banning = !u.is_suspended;
    if (
      banning &&
      !window.confirm(
        `Ban @${u.handle} for violating community guidelines?\n\n` +
          `They are locked out of the app: they cannot post, comment, react, chat or be seen by anyone — including themselves.\n\n` +
          `This is a punishment, not a hide. Reversible at any time from here.`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: "user",
          targetId: u.id,
          action: banning ? "suspend" : "unsuspend",
        }),
      });
      if (!res.ok) throw new Error();
      // Patched in place for the same reason the hide toggle is — see there.
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_suspended: banning } : x)));
    } catch {
      setError("That change didn't save.");
    } finally {
      setBusyId(null);
    }
  };

  /*
    0261 (owner, 2026-10-18: "I want admin to be able to reset someone's age answers"). Clears the
    answer only — the member answers again the next time a Mature post asks. Audited on the server.
  */
  const resetAge = async (u: AdminUser) => {
    if (!window.confirm(`Reset @${u.handle}'s age answer (${ageText(u.age)})?\n\nThey'll be asked for their date of birth again the next time they open or post Mature (18+) content. Until then they can't see or post it.`)) return;
    setBusyId(u.id);
    setError(null);
    try {
      const res = await fetch("/api/admin/users/age", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: u.id }) });
      if (!res.ok) throw new Error();
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, age: { status: "none", eligibleOn: null } } : x)));
    } catch {
      setError("That reset didn't save.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-border/60 bg-card p-5 shadow-soft">
      <h2 className="flex items-center gap-2 font-semibold text-[15px]">
        <ShieldCheck className="h-4 w-4 text-primary" />
        Accounts — hide or ban
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        <strong>Hide</strong> keeps an account posting and chatting with its existing friends but removes it from
        strangers — not a punishment. <strong>Ban</strong> locks the account out of the app entirely for violating
        community guidelines. Both work without a report, and both are reversible. <strong>Reset age</strong> clears
        an account&apos;s 18+ answer so they answer again.
      </p>

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by handle or name…"
          aria-label="Search accounts"
          className="h-11 w-full rounded-xl bg-secondary/60 pl-9 pr-3 text-sm outline-none ring-1 ring-inset ring-transparent transition focus:bg-background focus:ring-primary"
        />
      </div>

      {error ? <p className="mt-3 text-sm text-rose-500">{error}</p> : null}

      <ul className="mt-3 divide-y divide-border/50">
        {loading && users.length === 0 ? (
          <li className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading accounts…
          </li>
        ) : users.length === 0 ? (
          <li className="py-6 text-center text-sm text-muted-foreground">No accounts match that search.</li>
        ) : (
          users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-xs font-bold">
                {u.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={u.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  (u.display_name ?? u.handle ?? "?").charAt(0).toUpperCase()
                )}
              </span>
              <span className="min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-40">
                <Link
                  href={`${profilePath(u.handle)}`}
                  className="block truncate text-sm font-semibold hover:underline"
                >
                  {u.display_name || `@${u.handle}`}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">
                  @{u.handle}
                  {/* Suspension is the stronger state and outranks a hide, so name it
                      first — an admin must never read "friends only" on an account
                      that is in fact fully locked out. */}
                  {u.is_suspended
                    ? " · suspended (full lockout)"
                    : u.is_hidden
                      ? " · hidden · friends only"
                      : ""}
                  {` · ${ageText(u.age)}`}
                </span>
              </span>
              {u.age && u.age.status !== "none" ? (
                <button
                  type="button"
                  onClick={() => void resetAge(u)}
                  disabled={busyId === u.id}
                  aria-label={`Reset @${u.handle}'s age answer`}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold transition hover:bg-secondary/80 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  Reset age
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void toggleHidden(u)}
                disabled={busyId === u.id}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50",
                  u.is_hidden
                    ? "bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400"
                    : "bg-red-500/15 text-red-600 hover:bg-red-500/25 dark:text-red-400",
                )}
              >
                {busyId === u.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : u.is_hidden ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
                {u.is_hidden ? "Unhide" : "Hide"}
              </button>
              {/*
                Ban sits next to Hide but is styled to outrank it: a solid fill
                rather than a tint, because the two actions are one tap apart and
                only one of them is a punishment. An admin must never reach for
                the wrong one because they look interchangeable.
              */}
              <button
                type="button"
                onClick={() => void toggleBanned(u)}
                disabled={busyId === u.id}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50",
                  u.is_suspended
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : "bg-red-600 text-white hover:bg-red-700",
                )}
              >
                {busyId === u.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Ban className="h-3.5 w-3.5" />
                )}
                {u.is_suspended ? "Unban" : "Ban"}
              </button>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
