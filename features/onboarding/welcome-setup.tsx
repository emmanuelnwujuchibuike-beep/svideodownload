"use client";

import { ArrowRight, Check, ChevronDown, CircleAlert, Hand, Loader2, MapPin } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { ImageUpload } from "@/components/social/image-upload";
import { BirthDatePicker } from "@/features/onboarding/birth-date-picker";
import lampDay from "@/features/onboarding/notebook/lamp-day.webp";
import lampNight from "@/features/onboarding/notebook/lamp-night.webp";
import notebookDay from "@/features/onboarding/notebook/notebook-day.webp";
import notebookNight from "@/features/onboarding/notebook/notebook-night.webp";
import { EMPTY_LOCATION, LocationFields, saveLocation } from "@/features/profile/location-editor";
import { BIRTH_DATE_PROBLEM_TEXT, checkBirthDate, evaluateBirthDate } from "@/lib/age/age";
import type { MemberLocation } from "@/lib/profile/location";
import { SHOWCASE_PLATFORMS } from "@/lib/platforms";
import { cn } from "@/lib/utils";

/*
  🔴 THE NUMBER IS DERIVED, because it has now been wrong TWICE.

  It read "20+ platforms" (nearly double), was corrected to a hard-coded 12,
  and 12 was also wrong — youtube was unpromoted after the AdSense "low value
  content" rejections, leaving ELEVEN. A comment two lines up said "the real
  11" while the string beside it said 12, which is what a hand-maintained
  count always ends up doing.

  SHOWCASE_PLATFORMS is the same array the landing's platform grid renders, so
  the claim and the tiles are one fact shown twice and cannot disagree again.
  See lib/platform/modules.ts, whose tagline the same error reached.
*/
const PERKS = [
  `Save video & audio from ${SHOWCASE_PLATFORMS.length} social platforms`,
  "Post, follow & chat with friends",
  "Trending reels & latest news",
];

/*
  THE NOTEBOOK AND THE LAMP (owner, 2026-12-12): "the page feels like a note … a realistic notebook … both in light and
  dark mode" — on mobile only — then "put a realistic lamp at the top of the page so it feels like it's the lamp that's
  lighting up the page … the lamp should be like it's on the roof … when an incorrect username or anything is entered,
  the lamp light should flash", and the whole page "ultra professional, premium, less cluttered … cleaner".

  On a phone the form is written on a Blender-rendered spiral notebook (scripts/art/welcome-notebook.py) lit by a
  pendant lamp hanging from the top of the screen (scripts/art/welcome-lamp.py). Both are CSS backgrounds, so only the
  day OR the night pictures load. The form starts right of the page's red margin, as you would write on it.

  The flash: a wrong entry makes the lamp flicker like a bulb catching — the bulb dims, the light on the page drops and
  comes back twice. Opacity and a small image's brightness only, for 0.9 s, and only when something is wrong.
  Computers keep the two-column layout with the same clean form.
*/
const ART = {
  "--wn-day": `url(${notebookDay.src})`,
  "--wn-night": `url(${notebookNight.src})`,
  "--wn-lamp-day": `url(${lampDay.src})`,
  "--wn-lamp-night": `url(${lampNight.src})`,
  "--wn-lamp-ratio": `${lampDay.width} / ${lampDay.height}`,
} as CSSProperties;

/** The lamp's width on a phone (vw), and its height from the picture: the writing starts under it. */
const LAMP_VW = 38;
const LAMP_H = (LAMP_VW * lampDay.height) / lampDay.width;

const FLASH_CSS = `
@keyframes wn-bulb{0%,100%{filter:none}8%{filter:brightness(.35)}16%{filter:none}30%{filter:brightness(.45)}44%,100%{filter:none}}
@keyframes wn-dark{0%,100%{opacity:0}8%{opacity:.5}16%{opacity:.05}30%{opacity:.4}44%{opacity:0}}
@keyframes wn-halo{0%,100%{opacity:1}8%{opacity:.1}16%{opacity:.9}30%{opacity:.2}44%{opacity:1}}
.wn-flash .wn-lamp{animation:wn-bulb .9s steps(1,end) both}
.wn-flash .wn-dim{animation:wn-dark .9s ease-out both}
.wn-flash .wn-halo{animation:wn-halo .9s steps(1,end) both}
@media (prefers-reduced-motion:reduce){.wn-flash .wn-lamp,.wn-flash .wn-dim,.wn-flash .wn-halo{animation-duration:.3s}}
`;

/** A field on the paper: a clean white insert on a phone, the usual field on a computer. */
const FIELD =
  "h-12 w-full rounded-2xl bg-background/90 px-4 text-[15px] text-foreground outline-none ring-1 ring-inset ring-black/10 shadow-[0_1px_0_rgba(255,255,255,0.6),0_6px_18px_-10px_rgba(60,40,20,0.35)] transition placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-primary dark:bg-black/45 dark:ring-white/12 dark:shadow-none lg:bg-background lg:dark:bg-background";

function Label({ htmlFor, children, hint }: { htmlFor?: string; children: string; hint?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 flex items-baseline justify-between gap-3">
      <span className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-foreground/60">{children}</span>
      {hint ? <span className="text-[12px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function Note({ tone = "muted", children }: { tone?: "muted" | "ok" | "bad"; children: ReactNode }) {
  return (
    <p className={cn("mt-2 flex items-start gap-1.5 text-[12.5px] leading-snug", tone === "bad" ? "text-red-600 dark:text-red-400" : tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
      {tone === "bad" ? <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> : tone === "ok" ? <Check className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
      <span>{children}</span>
    </p>
  );
}

/** First-run onboarding — a user must claim a username before using the app. */
export function WelcomeSetup({
  email,
  initialDisplayName,
  initialAvatarUrl,
}: {
  email: string | null;
  initialDisplayName: string;
  initialAvatarUrl: string | null;
}) {
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState(initialDisplayName || (email ? email.split("@")[0] ?? "" : ""));
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** set once "Enter Frenz" is tapped: every unfinished field then says what it needs */
  const [tried, setTried] = useState(false);
  /** bumps on every wrong entry: the lamp flickers once per bump */
  const [flash, setFlash] = useState(0);
  const lampFlash = () => setFlash((n) => n + 1);
  /** the flicker class is on for one play — off for a frame first, so a second wrong entry replays it */
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    if (!flash) return;
    setFlashing(false);
    const raf = requestAnimationFrame(() => setFlashing(true));
    const done = setTimeout(() => setFlashing(false), 950);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(done);
    };
  }, [flash]);

  /*
    Date of birth, with the username (owner, 2026-11-27: "make users that are signing in set up their date of birth on
    sign-in while writing the username"). It is the existing age check (lib/age, /api/age, 0261): the server decides
    from the date and keeps only the outcome — adult, or the day a minor turns 18 — never the date itself. An adult
    date needs the "I'm 18 or older" confirmation, as everywhere else the check is asked.
  */
  const [dob, setDob] = useState("");
  // 0344: country and city — optional; left empty, nothing is saved
  const [loc, setLoc] = useState<MemberLocation>(EMPTY_LOCATION);
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  /*
    The location fields are drawn once the fold is opened: their country names come from the browser's Intl, which
    spells some differently from the server's ("Falkland Islands (Islas Malvinas)"), and that mismatch made React
    re-render the whole form on load. Folded away, they need not be in the first HTML at all.
  */
  const [locOpen, setLocOpen] = useState(false);
  const dobChecked = dob ? checkBirthDate(dob) : null;
  const dobAdult = dobChecked?.ok ? evaluateBirthDate(dobChecked.dob).result === "adult" : false;
  const dobValid = !!dobChecked?.ok && (!dobAdult || adultConfirmed);

  const cleanHandle = handle.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  const valid = cleanHandle.length >= 3 && cleanHandle.length <= 20 && dobValid;

  // what is wrong with the username as typed — said at once, not silently stripped
  const handleProblem = /[^a-z0-9_]/i.test(handle.trim())
    ? "Only letters, numbers and underscores."
    : cleanHandle.length > 20
      ? "Keep it to 20 characters or fewer."
      : tried && cleanHandle.length < 3
        ? "Choose a username of at least 3 characters."
        : null;
  const dobProblem = dob && dobChecked && !dobChecked.ok ? BIRTH_DATE_PROBLEM_TEXT[dobChecked.problem] : tried && !dob ? "Choose your day, month and year." : null;
  const adultProblem = tried && dobAdult && !adultConfirmed ? "Confirm you're 18 or older to continue." : null;

  // the lamp flickers the moment a new problem appears
  const problemKey = [handleProblem, dobProblem, err].filter(Boolean).join("|");
  const lastProblem = useRef("");
  useEffect(() => {
    if (problemKey && problemKey !== lastProblem.current) lampFlash();
    lastProblem.current = problemKey;
  }, [problemKey]);

  const submit = async () => {
    if (busy) return;
    if (!valid) {
      // every tap answers: the unfinished fields say what they need, and the lamp flickers
      setTried(true);
      lampFlash();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: cleanHandle,
          display_name: displayName.trim() || cleanHandle,
          avatar_url: avatarUrl || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErr(json.error ?? "Couldn't save. Try another username.");
        return;
      }
      // the age check, now that the account exists — a database without 0261 never stops them getting in
      const age = await fetch("/api/age", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ birthDate: dob, confirm: dobAdult && adultConfirmed }),
      }).catch(() => null);
      if (age && !age.ok && age.status !== 503) {
        const a = (await age.json().catch(() => null)) as { error?: string } | null;
        setErr(a?.error ?? "Couldn't save your date of birth. Check it and try again.");
        return;
      }
      // 0344: the location, when one was chosen — a failure here never stops them getting in (they can set it in Privacy)
      if (loc.countryCode || loc.city) await saveLocation(loc);
      // Hard navigation guarantees /home re-renders with the fresh handle (no
      // stale-profile bounce back to /welcome).
      // owner 2026-12-01: a new member lands on their own profile (/me), not the feed
      window.location.assign("/me");
    } catch {
      setErr("Network error.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={cn("frenz-ui relative isolate grid min-h-screen bg-[#cfc8bd] dark:bg-[#0b0908] lg:grid-cols-2 lg:bg-background lg:dark:bg-background", flashing && "wn-flash")} style={ART}>
      <style href="wn-flash" precedence="default">
        {FLASH_CSS}
      </style>

      {/*
        ── phones: the notebook and the lamp's light on it — FIXED, so the page fills any phone and the writing scrolls
        over it (one still layer: nothing repaints on scroll). Cover + top: the full width of the page on every phone.
      */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0 lg:hidden">
        <div className="absolute inset-0 bg-[image:var(--wn-day)] bg-cover bg-top bg-no-repeat dark:bg-[image:var(--wn-night)]" />
        {/* the room going dark for a moment when the bulb flickers */}
        <div className="wn-dim absolute inset-0 bg-black opacity-0" />
        {/* the glow around the bulb */}
        <div
          className="wn-halo absolute left-1/2 -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,214,150,0.55),rgba(255,190,120,0.18)_55%,transparent)] dark:bg-[radial-gradient(closest-side,rgba(255,200,130,0.5),rgba(255,170,100,0.14)_55%,transparent)]"
          style={{ width: `${LAMP_VW * 1.5}vw`, height: `${LAMP_VW * 0.8}vw`, top: `${LAMP_H - LAMP_VW * 0.48}vw` }}
        />
      </div>
      {/* the lamp, hanging from the ceiling in front of the page: the writing passes under it as you scroll */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-20 lg:hidden">
        <div
          className="wn-lamp absolute left-1/2 top-0 -translate-x-1/2 bg-[image:var(--wn-lamp-day)] bg-contain bg-top bg-no-repeat dark:bg-[image:var(--wn-lamp-night)]"
          style={{ width: `${LAMP_VW}vw`, aspectRatio: "var(--wn-lamp-ratio)" }}
        />
      </div>

      {/* ── computers: the brand panel ── */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-blue-600 via-violet-600 to-purple-700 p-12 text-white lg:flex lg:flex-col lg:justify-center">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-72 w-72 rounded-full bg-white/15 blur-3xl motion-safe:animate-drift" />
        <span className="relative inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wide ring-1 ring-inset ring-white/25">
          <Hand className="h-3.5 w-3.5" /> Welcome to Frenz
        </span>
        <h1 className="relative mt-5 max-w-md text-4xl font-extrabold leading-[1.05] tracking-[-0.03em]">Let&apos;s set up your account</h1>
        <p className="relative mt-3 max-w-sm text-white/85">Pick a username and you&apos;re in — it&apos;s how friends find you on Frenz.</p>
        <ul className="relative mt-8 space-y-3">
          {PERKS.map((p) => (
            <li key={p} className="flex items-center gap-3 text-sm text-white/90">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15">
                <Check className="h-3.5 w-3.5" />
              </span>
              {p}
            </li>
          ))}
        </ul>
      </aside>

      {/* ── the form: on a phone written on the page, right of its red margin, under the lamp ── */}
      <section
        className="relative z-10 flex flex-col items-center pb-16 pl-[calc(12vw+6px)] pr-[7vw] pt-[var(--wn-top)] sm:px-8 lg:justify-center lg:py-14"
        style={{ "--wn-top": `calc(${LAMP_H}vw + 1.25rem)` } as CSSProperties}
      >
        <form
          className="w-full max-w-[24rem]"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.18em] text-foreground/55">Welcome to Frenz</p>
          <h2 className="mt-2 font-heading text-[2.1rem] font-bold leading-[1.05] tracking-[-0.035em]">
            Create your <span className="font-light">profile</span>
          </h2>
          <p className="mt-2 text-[15px] text-foreground/65">This takes less than a minute.</p>

          {/* You: the photo and the name, side by side */}
          <div className="mt-8 flex items-center gap-4">
            <ImageUpload kind="avatar" tone="paper" value={avatarUrl} onChange={setAvatarUrl} />
            <div className="min-w-0 flex-1">
              <Label htmlFor="welcome-name">Your name</Label>
              <input id="welcome-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} placeholder="Your name" autoComplete="name" className={FIELD} />
            </div>
          </div>

          {/* Username */}
          <div className="mt-6">
            <Label htmlFor="welcome-handle">Username</Label>
            <div className={cn(FIELD, "flex items-center gap-1 px-0 focus-within:ring-2 focus-within:ring-primary", handleProblem && "ring-red-500/60 dark:ring-red-400/60")}>
              <span className="pl-4 text-[15px] text-muted-foreground">@</span>
              <input
                id="welcome-handle"
                value={handle}
                onChange={(e) => setHandle(e.target.value.toLowerCase())}
                placeholder="yourname"
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={!!handleProblem}
                className="h-full w-full bg-transparent pr-4 text-[15px] outline-none"
              />
              {!handleProblem && cleanHandle.length >= 3 ? <Check className="mr-4 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : null}
            </div>
            {handleProblem ? (
              <Note tone="bad">{handleProblem}</Note>
            ) : cleanHandle.length >= 3 ? (
              <Note tone="ok">
                You&apos;ll be <span className="font-semibold text-foreground">@{cleanHandle}</span>
              </Note>
            ) : (
              <Note>3–20 letters, numbers or underscores.</Note>
            )}
          </div>

          {/* Date of birth — with the username (owner, 2026-11-27); Day / Month / Year (2026-12-12) */}
          <div className="mt-6">
            <Label htmlFor="welcome-dob-day">Date of birth</Label>
            {/* Day / Month / Year — an empty date input draws NOTHING on iPhone (the blank gap in the owner's screenshot) */}
            <BirthDatePicker idPrefix="welcome-dob" onChange={setDob} selectClassName={cn(FIELD, "pl-4", dobProblem && "ring-red-500/60 dark:ring-red-400/60")} />
            {dobProblem ? <Note tone="bad">{dobProblem}</Note> : <Note>For your age check and a birthday wish. The year is never kept or shown.</Note>}
            {dobAdult ? (
              <label className="mt-3 flex min-h-[2.75rem] cursor-pointer items-center gap-3 text-[14px]">
                <input type="checkbox" checked={adultConfirmed} onChange={(e) => setAdultConfirmed(e.target.checked)} className="h-5 w-5 rounded accent-foreground" />
                I confirm I&apos;m 18 or older
              </label>
            ) : null}
            {adultProblem ? <Note tone="bad">{adultProblem}</Note> : null}
          </div>

          {/* Location — optional, folded away (owner, 2026-12-10: "set it up on sign up or skip … set it up later") */}
          <details className="group mt-6 border-y border-black/10 dark:border-white/10" onToggle={(e) => setLocOpen(e.currentTarget.open)}>
            <summary className="flex min-h-[3.25rem] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2.5 text-[14.5px] font-medium">
                <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden />
                Add your location
                <span className="text-[12.5px] font-normal text-muted-foreground">Optional</span>
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="pb-4">
              {locOpen ? <LocationFields value={loc} onChange={setLoc} /> : null}
              <Note>You can change it later in Privacy.</Note>
            </div>
          </details>

          {err ? (
            <div className="mt-5">
              <Note tone="bad">{err}</Note>
            </div>
          ) : null}

          <button
            type="submit"
            aria-busy={busy}
            className={cn(
              "mt-7 inline-flex h-[3.25rem] w-full items-center justify-center gap-2 rounded-full bg-foreground text-[15.5px] font-semibold text-background shadow-[0_10px_24px_-12px_rgba(20,12,4,0.55)] transition active:scale-[0.99]",
              !valid && "opacity-80",
            )}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Enter Frenz <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
          {email ? <p className="mt-4 text-center text-[12.5px] text-muted-foreground">Signed in as {email}</p> : null}
        </form>
      </section>
    </main>
  );
}
