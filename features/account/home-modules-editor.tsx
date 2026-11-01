"use client";

import { Reorder, useDragControls } from "framer-motion";
import { ChevronDown, ChevronUp, Clock, Eye, EyeOff, Flame, GripVertical, Loader2, RotateCcw, ThumbsDown, ThumbsUp, Users, VolumeX, X, LayoutGrid, CircleDashed } from "lucide-react";
import { useState } from "react";

import { useRefreshAfterSave } from "@/features/app-shell/use-refresh-after-save";

import { categoryLabel, type Category } from "@/lib/social/categories";
import {
  DEFAULT_HOME_PREFERENCES,
  HOME_MODULE_LABELS,
  type HomeModuleKey,
  type HomePreferences,
} from "@/lib/social/home-preferences-shared";
import { cn } from "@/lib/utils";

const MODULE_ICON: Record<HomeModuleKey, typeof Clock> = {
  stories: CircleDashed,
  trending_reels: Flame,
  continue_watching: Clock,
};

/**
 * Home Module Editor (Feature 17 Part 13) — drag-to-reorder + hide/show for
 * the optional Home sections (Stories/Trending Reels/Continue Watching),
 * plus the real feed-behavior toggles ("prioritize my friends", "fewer
 * reposts", Quiet Mode). Friend Activity was retired as a Home module
 * (2026-07-11, owner: avoid Home clutter) — it now lives only on /friends.
 * The main feed itself is never in this list — it's infinite and always
 * renders last, "reordering" it isn't meaningful. First real use of
 * framer-motion's `Reorder` in this codebase (already a dependency
 * everywhere else, so no new package).
 */
export function HomeModulesEditor({ preferences }: { preferences: HomePreferences }) {
  // Home is kept in the app's page cache: after a save it must show the new layout on the next tap (2026-11-01)
  const refreshAfterSave = useRefreshAfterSave();
  const [order, setOrder] = useState<HomeModuleKey[]>(preferences.moduleOrder);
  const [hidden, setHidden] = useState<Set<HomeModuleKey>>(new Set(preferences.hiddenModules));
  const [preferFriends, setPreferFriends] = useState(preferences.preferFriends);
  const [fewerReposts, setFewerReposts] = useState(preferences.fewerReposts);
  const [quietMode, setQuietMode] = useState(preferences.quietMode);
  const [mutedCategories, setMutedCategories] = useState<Category[]>(preferences.mutedCategories);
  const [boostedCategories, setBoostedCategories] = useState<Category[]>(preferences.boostedCategories);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const toggleHidden = (key: HomeModuleKey) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const reset = () => {
    setOrder(DEFAULT_HOME_PREFERENCES.moduleOrder);
    setHidden(new Set());
    setPreferFriends(false);
    setFewerReposts(false);
    setQuietMode(false);
    setMsg(null);
    // Deliberately does NOT touch muted/boosted categories — those are their
    // own independently-persisted preference (see `removeCategory` below),
    // not part of this "reset the Home layout" action.
  };

  // Everything this button manages (module order/visibility + the 3 feed
  // toggles) is only ever written from THIS one form, so there's no other
  // surface that could have changed it since the page loaded — safe to send
  // as one batched PATCH. Muted/boosted categories are deliberately NOT
  // included here (see `removeCategory`): those can ALSO be changed from a
  // feed card's "why am I seeing this" sheet while this page is open (a
  // second tab, or just left mounted), so bundling them into this batched
  // save risked silently overwriting a newer change with what this form
  // loaded at mount — a real lost-update race.
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/home-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleOrder: order,
          hiddenModules: [...hidden],
          preferFriends,
          fewerReposts,
          quietMode,
        }),
      });
      setMsg(res.ok ? { ok: true, text: "Home preferences saved." } : { ok: false, text: "Couldn't save." });
      if (res.ok) refreshAfterSave();
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(false);
    }
  };

  // Removing a category chip is its own small, immediate action (like the
  // Unmute button elsewhere on this same page) — persisted the instant it's
  // tapped, sending ONLY the one field that changed, exactly the partial-PATCH
  // shape `/api/home-preferences` was built for. Optimistic, with rollback.
  const removeCategory = async (list: "muted" | "boosted", c: Category) => {
    const setList = list === "muted" ? setMutedCategories : setBoostedCategories;
    const prev = list === "muted" ? mutedCategories : boostedCategories;
    const next = prev.filter((x) => x !== c);
    setList(next);
    try {
      const res = await fetch("/api/home-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(list === "muted" ? { mutedCategories: next } : { boostedCategories: next }),
      });
      if (!res.ok) throw new Error();
      refreshAfterSave();
    } catch {
      setList(prev); // rollback
    }
  };

  return (
    <div id="home-preferences" className="scroll-mt-24 border-b border-border/60 p-6 sm:p-8">
      <div className="mb-1 flex items-center gap-2">
        <LayoutGrid className="h-5 w-5 text-primary" />
        <h2 className="text-base font-semibold">Home &amp; feed</h2>
      </div>
      <p className="mb-5 text-xs text-muted-foreground">
        Reorder or hide Home sections, and tell your feed what you want more or less of. Syncs across every device.
      </p>

      <p className="mb-2 text-xs font-semibold text-muted-foreground">Home sections</p>
      <Reorder.Group axis="y" values={order} onReorder={setOrder} className="space-y-2">
        {order.map((key, i) => (
          <ModuleRow
            key={key}
            module={key}
            isHidden={hidden.has(key)}
            onToggle={() => toggleHidden(key)}
            isFirst={i === 0}
            isLast={i === order.length - 1}
            onMove={(dir) => {
              setOrder((prev) => {
                const idx = prev.indexOf(key);
                const swapWith = dir === "up" ? idx - 1 : idx + 1;
                if (swapWith < 0 || swapWith >= prev.length) return prev;
                const next = [...prev];
                [next[idx], next[swapWith]] = [next[swapWith]!, next[idx]!];
                return next;
              });
            }}
          />
        ))}
      </Reorder.Group>
      <p className="mt-1.5 text-[11px] text-muted-foreground">Drag to reorder, or use the ↑/↓ buttons.</p>

      <div className="mt-5 space-y-2.5">
        <p className="mb-2 text-xs font-semibold text-muted-foreground">Feed behavior</p>
        <ToggleRow
          icon={Users}
          title="Prioritize my friends"
          desc="Boost posts from people you're friends with in For You"
          on={preferFriends}
          onToggle={() => setPreferFriends((v) => !v)}
        />
        <ToggleRow
          icon={EyeOff}
          title="Show fewer reposts"
          desc="Stop surfacing reposts from people you follow at the top of your feed"
          on={fewerReposts}
          onToggle={() => setFewerReposts((v) => !v)}
        />
        <ToggleRow
          icon={VolumeX}
          title="Quiet Mode"
          desc="Fewer discovery cards and catch-up banners — a calmer feed"
          on={quietMode}
          onToggle={() => setQuietMode((v) => !v)}
        />
      </div>

      {/* Content preferences (Feature 17 Part 14's Trust Dashboard) — the same
          mute/boost-by-category choices made from a feed card's "why am I
          seeing this" sheet, reviewable and removable here in one place. */}
      {mutedCategories.length > 0 || boostedCategories.length > 0 ? (
        <div className="mt-5 space-y-2.5">
          <p className="mb-2 text-xs font-semibold text-muted-foreground">Content preferences</p>
          {boostedCategories.length > 0 ? (
            <ChipRow
              icon={ThumbsUp}
              label="Seeing more of"
              categories={boostedCategories}
              onRemove={(c) => void removeCategory("boosted", c)}
            />
          ) : null}
          {mutedCategories.length > 0 ? (
            <ChipRow
              icon={ThumbsDown}
              label="Hidden from For You"
              categories={mutedCategories}
              onRemove={(c) => void removeCategory("muted", c)}
            />
          ) : null}
        </div>
      ) : null}

      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
        </button>
        <button
          type="button"
          onClick={reset}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted-foreground transition hover:bg-secondary"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset to default
        </button>
        {msg ? <span className={cn("text-sm", msg.ok ? "text-green-500" : "text-red-400")}>{msg.text}</span> : null}
      </div>
    </div>
  );
}

function ModuleRow({
  module,
  isHidden,
  onToggle,
  isFirst,
  isLast,
  onMove,
}: {
  module: HomeModuleKey;
  isHidden: boolean;
  onToggle: () => void;
  isFirst: boolean;
  isLast: boolean;
  onMove: (direction: "up" | "down") => void;
}) {
  const controls = useDragControls();
  const Icon = MODULE_ICON[module];
  const label = HOME_MODULE_LABELS[module];
  return (
    <Reorder.Item
      value={module}
      dragListener={false}
      dragControls={controls}
      className={cn(
        "flex items-center gap-3 rounded-2xl border border-border/60 bg-secondary/15 p-3.5",
        isHidden && "opacity-50",
      )}
    >
      <button
        type="button"
        onPointerDown={(e) => controls.start(e)}
        aria-label={`Drag to reorder ${label}`}
        className="shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 text-sm font-medium">{label}</span>
      {/* Keyboard-operable alternative to dragging — the drag handle above
          has no keyboard equivalent, so a keyboard-only user could hide/show
          a section but never reorder it without these. */}
      <div className="flex shrink-0 flex-col">
        <button
          type="button"
          onClick={() => onMove("up")}
          disabled={isFirst}
          aria-label={`Move ${label} up`}
          className="rounded-t-md p-0.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground disabled:opacity-30"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onMove("down")}
          disabled={isLast}
          aria-label={`Move ${label} down`}
          className="rounded-b-md p-0.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground disabled:opacity-30"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={!isHidden}
        aria-label={isHidden ? `Show ${label}` : `Hide ${label}`}
        className="shrink-0 rounded-lg p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
      >
        {isHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </Reorder.Item>
  );
}

function ChipRow({
  icon: Icon,
  label,
  categories,
  onRemove,
}: {
  icon: typeof Clock;
  label: string;
  categories: Category[];
  onRemove: (c: Category) => void;
}) {
  return (
    <div className="rounded-2xl border border-border/60 bg-secondary/15 p-3.5">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onRemove(c)}
            aria-label={`Remove ${categoryLabel(c)}`}
            className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-foreground transition hover:bg-secondary/70"
          >
            {categoryLabel(c)} <X className="h-3 w-3 text-muted-foreground" />
          </button>
        ))}
      </div>
    </div>
  );
}

function ToggleRow({
  icon: Icon,
  title,
  desc,
  on,
  onToggle,
}: {
  icon: typeof Clock;
  title: string;
  desc: string;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border/60 bg-secondary/15 p-3.5 text-left transition hover:border-foreground/15"
    >
      <span className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium">{title}</span>
          <span className="block text-xs text-muted-foreground">{desc}</span>
        </span>
      </span>
      <span
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          on ? "bg-primary" : "bg-secondary ring-1 ring-inset ring-border",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
            on ? "translate-x-6" : "translate-x-1",
          )}
        />
      </span>
    </button>
  );
}
