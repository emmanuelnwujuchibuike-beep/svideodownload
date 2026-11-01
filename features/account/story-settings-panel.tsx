"use client";

import { Check, EyeOff, Loader2, Search, Star, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { loadPeople, PeoplePickerGrid, type Person } from "@/features/social/people-picker";
import {
  STORY_AUDIENCE_OPTIONS,
  STORY_REPLY_OPTIONS,
  type StoryAudienceChoice,
  type StoryReplyRule,
  type StorySettings,
} from "@/lib/social/story-settings";
import { cn } from "@/lib/utils";

import { useRefreshAfterSave } from "@/features/app-shell/use-refresh-after-save";
/**
 * Settings → Stories (0313, owner 2026-10-31: "build all story features professionally").
 *
 *   Who sees your stories   the composer's default audience: everyone who can see your stories, or close friends
 *   Hide story from         people who never see your stories, whatever else is true
 *   Replies & reactions     everyone / people you follow / off
 *   Resharing               whether new stories may be added to other people's stories
 *
 * Saves per control, immediately, and reverts visibly when the write fails — a privacy screen must never show a
 * state it has not persisted (the Discovery settings' rule).
 */
export function StorySettingsPanel({ initial }: { initial: StorySettings }) {
  const refreshAfterSave = useRefreshAfterSave();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(
    async (patch: Partial<StorySettings>, key: string) => {
      const previous = value;
      setValue({ ...value, ...patch });
      setBusy(key);
      setError(null);
      try {
        const res = await fetch("/api/stories/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save that.");
        refreshAfterSave();
      } catch (e) {
        setValue(previous);
        setError(e instanceof Error ? e.message : "Couldn't save that.");
      } finally {
        setBusy(null);
      }
    },
    [value, refreshAfterSave],
  );

  return (
    <div className="space-y-5">
      {error ? <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-600">{error}</p> : null}

      <Section title="Who sees your stories" blurb="The audience a new story starts with. You can still change it for one story in the composer.">
        {STORY_AUDIENCE_OPTIONS.map((o, i) => (
          <Choice
            key={o.key}
            label={o.label}
            blurb={o.blurb}
            on={value.defaultAudience === o.key}
            busy={busy === `aud-${o.key}`}
            divider={i > 0}
            icon={o.key === "close_friends" ? <Star className="h-4 w-4 fill-emerald-500 text-emerald-500" /> : null}
            onPick={() => value.defaultAudience !== o.key && void save({ defaultAudience: o.key as StoryAudienceChoice }, `aud-${o.key}`)}
          />
        ))}
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
          Close friends are the friends you star as favourites.{" "}
          <Link href="/friends" className="font-semibold text-primary">
            Choose close friends
          </Link>
        </p>
      </Section>

      <HiddenFrom />

      <Section title="Replies & reactions" blurb="Who can reply to or react to your stories. Each story also has its own “Allow replies” switch in Story options.">
        {STORY_REPLY_OPTIONS.map((o, i) => (
          <Choice
            key={o.key}
            label={o.label}
            blurb={o.blurb}
            on={value.replies === o.key}
            busy={busy === `rep-${o.key}`}
            divider={i > 0}
            onPick={() => value.replies !== o.key && void save({ replies: o.key as StoryReplyRule }, `rep-${o.key}`)}
          />
        ))}
      </Section>

      <Section title="Sharing">
        <button
          type="button"
          role="switch"
          aria-checked={value.allowReshare}
          onClick={() => void save({ allowReshare: !value.allowReshare }, "reshare")}
          className="flex w-full items-center gap-3 px-4 py-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Allow resharing</span>
            <span className="block text-xs text-muted-foreground">New stories can be added to other people&apos;s stories or sent in a chat. Change any one story in Story options.</span>
          </span>
          {busy === "reshare" ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : <Toggle on={value.allowReshare} />}
        </button>
      </Section>
    </div>
  );
}

/** Hide story from: the current list, and a picker over the people you know (recent chats + friends). */
function HiddenFrom() {
  const [hidden, setHidden] = useState<Person[] | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/stories/hidden")
      .then((r) => (r.ok ? r.json() : { people: [] }))
      .then((j: { people?: Person[] }) => live && setHidden(j.people ?? []))
      .catch(() => live && setHidden([]));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!picking || people) return;
    loadPeople()
      .then(setPeople)
      .catch(() => setPeople([]));
  }, [picking, people]);

  const hiddenIds = useMemo(() => new Set((hidden ?? []).map((p) => p.id)), [hidden]);

  const toggle = async (person: Person) => {
    const on = hiddenIds.has(person.id);
    const previous = hidden ?? [];
    setHidden(on ? previous.filter((p) => p.id !== person.id) : [person, ...previous]);
    setBusy(person.id);
    setError(null);
    try {
      const res = await fetch("/api/stories/hidden", { method: on ? "DELETE" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: person.id }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't save that.");
    } catch (e) {
      setHidden(previous);
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="Hide story from" blurb="These people never see your stories, even if they follow you or you are friends. They are not told.">
      {error ? <p className="px-4 pt-3 text-sm text-rose-600">{error}</p> : null}
      {hidden === null ? (
        <p className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : hidden.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">Nobody. Everyone who can see your stories sees them.</p>
      ) : (
        <ul>
          {hidden.map((p, i) => (
            <li key={p.id} className={cn("flex items-center gap-3 px-4 py-2.5", i > 0 && "border-t border-border")}>
              <Avatar person={p} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{p.displayName}</span>
                <span className="block truncate text-xs text-muted-foreground">@{p.handle}</span>
              </span>
              <button
                type="button"
                onClick={() => void toggle(p)}
                disabled={busy === p.id}
                aria-label={`Show your stories to @${p.handle} again`}
                className="flex h-8 items-center gap-1 rounded-full border border-border px-3 text-xs font-semibold transition hover:bg-secondary disabled:opacity-50"
              >
                {busy === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Unhide
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="border-t border-border p-3">
        {picking ? (
          <div>
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-secondary px-3">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search friends and chats"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
              <button type="button" onClick={() => (setPicking(false), setQuery(""))} className="text-xs font-semibold text-primary">
                Done
              </button>
            </div>
            <PeoplePickerGrid
              people={people}
              query={query}
              selected={hiddenIds}
              onToggle={(id) => {
                const person = people?.find((p) => p.id === id) ?? hidden?.find((p) => p.id === id);
                if (person && busy !== id) void toggle(person);
              }}
              max={60}
              emptyHint="Your friends and recent chats appear here."
            />
          </div>
        ) : (
          <button type="button" onClick={() => setPicking(true)} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold transition hover:bg-secondary">
            <EyeOff className="h-4 w-4" /> Choose people
          </button>
        )}
      </div>
    </Section>
  );
}

function Avatar({ person }: { person: Person }) {
  return (
    <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-secondary">
      {person.avatarUrl ? <Image src={person.avatarUrl} alt="" fill sizes="36px" className="object-cover" /> : null}
    </span>
  );
}

function Section({ title, blurb, children }: { title: string; blurb?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="px-0.5 text-sm font-bold">{title}</h2>
      {blurb ? <p className="mt-0.5 px-0.5 text-xs text-muted-foreground">{blurb}</p> : null}
      <div className="mt-2 overflow-hidden rounded-2xl border border-border bg-card">{children}</div>
    </section>
  );
}

function Choice({ label, blurb, on, busy, divider, icon, onPick }: { label: string; blurb: string; on: boolean; busy: boolean; divider: boolean; icon?: React.ReactNode; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-secondary/60", divider && "border-t border-border")}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted-foreground">{blurb}</span>
      </span>
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : (
        <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border-2", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
          {on ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
        </span>
      )}
    </button>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors", on ? "bg-primary" : "bg-muted")}>
      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
    </span>
  );
}
