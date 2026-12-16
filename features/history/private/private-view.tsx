"use client";

import { Check, FileAudio, Image as ImageIcon, KeyRound, Lock, LockOpen, Plus, Settings2, Video } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SmartThumb } from "@/components/ui/smart-thumb";
import { DeviceThumb } from "@/features/history/device-thumb";
import { MediaGallery } from "@/features/history/media-gallery";
import { useHistory } from "@/features/history/use-history";
import { GlassSheetShell } from "@/features/ui/glass-sheet-shell";
import { toast, Toaster } from "@/features/ui/toast";
import { haptic } from "@/lib/motion/haptics";
import { playSound } from "@/lib/notifications/sound-fx";
import { cn } from "@/lib/utils";
import type { DownloadRecord } from "@/types";

import { isSlowConnection } from "@/lib/pwa/use-network-status";
import { asRecord, deletePrivate, forgetPrivateLocally, getPrivateState, lockPrivateNow, moveToPrivate, privateAction, type PrivateState, returnToHistory, warmPrivate } from "./client";
import { type PinMode, PinSheet } from "./pin-sheet";
import { clearSessionMedia } from "./session-media";

/**
 * The History page's PRIVATE filter (owner 2026-12-15, migration 0354). Lives inside History — no new page.
 *
 * ONE PIN FOR THE WHOLE TAB (owner 2026-12-15): opening Private asks for the PIN at once. LOCKED, nothing of any item
 * shows — the server sends only ids and one-way fingerprints. UNLOCKED: the same gallery and player as History, fed from the server's
 * private list; nothing is kept on the device. It locks again after the member's inactivity timeout, when the app has
 * been in the background that long, on Lock, and on sign-out — and the server enforces every one of those itself.
 */

function tap() {
  haptic("light");
  playSound("tap");
}

const TIMEOUTS = [1, 5, 15, 30, 60] as const;

/** How many Private items warm into memory the moment the tab unlocks. */
export const PRIVATE_WARM_FIRST = 3;

export function PrivateView({ query }: { query: string }) {
  const [state, setState] = useState<PrivateState | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<PinMode | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addRecords, setAddRecords] = useState<DownloadRecord[] | null>(null);

  const asked = useRef(false);
  const load = useCallback(async () => {
    const s = await getPrivateState();
    if (!s) return setFailed(true);
    setFailed(false);
    setState(s);
    // anything private that this device still lists (made private on another device) leaves it now
    if (s.items.length) void forgetPrivateLocally(s.items);
    // the tab itself is behind the PIN: opening Private asks for it straight away (once — closing the sheet keeps it shut)
    if (s.signedIn && s.pinSet && !s.unlocked && !asked.current) {
      asked.current = true;
      setSheet("unlock");
    }
  }, []);
  useEffect(() => {
    void load();
    // leaving the Private tab drops every private file and picture held in memory
    return clearSessionMedia;
  }, [load]);

  const lock = useCallback(() => {
    lockPrivateNow();
    clearSessionMedia();
    setOpenId(null);
    setSettings(false);
    setAdding(false);
    setState((s) => (s ? { ...s, unlocked: false, items: s.items.map(({ id, match }) => ({ id, match })) } : s));
  }, []);

  /*
    Auto-lock (the server's sliding timeout is the real one; this makes the screen agree with it at once):
    - no touch or key for the timeout → lock;
    - back from the background after at least the timeout → lock.
  */
  const unlocked = !!state?.unlocked;
  const timeoutMs = (state?.timeoutMinutes ?? 5) * 60_000;
  const hiddenAt = useRef<number | null>(null);
  useEffect(() => {
    if (!unlocked) return;
    let timer = window.setTimeout(lock, timeoutMs);
    const touch = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(lock, timeoutMs);
    };
    const vis = () => {
      if (document.visibilityState === "hidden") hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current >= timeoutMs) lock();
      else touch();
    };
    window.addEventListener("pointerdown", touch, { passive: true });
    window.addEventListener("keydown", touch);
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [unlocked, timeoutMs, lock]);

  const records = useMemo(() => (state?.unlocked ? state.items.map(asRecord).filter((r): r is DownloadRecord => !!r) : []), [state]);
  // unlocked: the first few warm into memory at once, one at a time, so the first taps never wait (owner 2026-12-16)
  useEffect(() => {
    if (!records.length || isSlowConnection()) return;
    for (const r of records.slice(0, PRIVATE_WARM_FIRST)) warmPrivate(r);
  }, [records]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? records.filter((r) => r.title.toLowerCase().includes(q) || r.platformName.toLowerCase().includes(q)) : records), [records, q]);

  const onPinDone = async (mode: PinMode) => {
    setSheet(null);
    if (mode === "create") toast("Private PIN created.", "success");
    if (mode === "change") toast("Private PIN changed.", "success");
    if (mode === "forgot") {
      toast("PIN reset. Enter your new PIN to unlock.", "success");
      setSheet("unlock");
    }
    await load();
  };

  const remove = async (id: string) => {
    const rec = records.find((r) => r.id === id);
    if (!rec) return;
    const r = await deletePrivate([rec]);
    if (!r.ok) return r.status === 401 ? (lock(), setSheet("unlock")) : void toast(r.error, "error");
    toast("Deleted.", "success");
    setState((s) => (s ? { ...s, items: s.items.filter((i) => `private:${i.id}` !== id) } : s));
    void load(); // the storage meter
  };

  const makePublic = async (rec: DownloadRecord) => {
    const r = await returnToHistory([rec]);
    if (!r.ok) return r.status === 401 ? (lock(), setSheet("unlock")) : void toast(r.error, "error");
    toast("Back in History.", "success");
    setState((s) => (s ? { ...s, items: s.items.filter((i) => `private:${i.id}` !== rec.id) } : s));
    void load(); // the storage meter
  };

  const setTimeoutMinutes = async (m: number) => {
    tap();
    const r = await privateAction("timeout", { minutes: m });
    if (!r.ok) return void toast(r.error, "error");
    setState((s) => (s ? { ...s, timeoutMinutes: m } : s));
  };

  if (failed) {
    return (
      <Notice icon={<Lock size={22} aria-hidden />} title="Private History isn't available right now" body="Check your connection and try again.">
        <Button onClick={() => void load()}>Try again</Button>
      </Notice>
    );
  }
  if (!state) return <div className="min-h-[40svh]" aria-busy="true" aria-label="Loading Private History" />;

  // a guest only ever sees Sign in (owner, 2026-12-05)
  if (!state.signedIn) {
    return (
      <Notice icon={<Lock size={22} aria-hidden />} title="Private History" body="Sign in to keep downloads behind a PIN.">
        <Link href="/login?next=/history" className="inline-flex h-11 items-center justify-center rounded-full bg-frenz-ink px-6 text-[15px] font-bold text-white dark:bg-white dark:text-frenz-ink">
          Sign in
        </Link>
      </Notice>
    );
  }

  const sheets = (
    <>
      <Toaster fallback />
      <PinSheet open={sheet !== null} mode={sheet ?? "unlock"} onClose={() => { setSheet(null); setOpenId(null); }} onDone={(m) => void onPinDone(m)} onForgot={() => setSheet("forgot")} />
    </>
  );

  if (!state.pinSet) {
    return (
      <>
        <Notice icon={<Lock size={22} aria-hidden />} title="Keep downloads private" body="Choose Move to Private on any download to keep it here, behind a PIN. It leaves your normal History, search and this device's storage.">
          <Button onClick={() => { tap(); setSheet("create"); }}>Create Private PIN</Button>
        </Notice>
        {sheets}
      </>
    );
  }

  if (!state.unlocked) {
    return (
      <>
        <Notice icon={<Lock size={22} aria-hidden />} title="Private is locked" body="Enter your PIN to see your private downloads.">
          <Button onClick={() => { tap(); setSheet("unlock"); }}>Enter PIN</Button>
        </Notice>
        {sheets}
      </>
    );
  }

  const st = state.storage;
  return (
    <div className="frenz-ui">
      {/* the bar: what is here, how much of the plan it uses, and the controls */}
      <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-frenz-fill px-3.5 py-2.5">
        <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-semibold text-frenz-ink">
          <LockOpen size={16} className="shrink-0 text-frenz-violet" aria-hidden />
          <span className="truncate">
            {st && st.limit !== null ? `${bytes(st.used)} of ${bytes(st.limit)} used` : `${state.items.length} private`} · locks after {state.timeoutMinutes} min
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" aria-label="Private History settings" aria-expanded={settings} onClick={() => { tap(); setSettings((v) => !v); }} className="flex h-9 w-9 items-center justify-center rounded-full text-frenz-ink active:scale-95">
            <Settings2 size={18} aria-hidden />
          </button>
          <button type="button" aria-label="Add from History" onClick={() => { tap(); setAdding(true); }} className="flex h-9 w-9 items-center justify-center rounded-full text-frenz-ink active:scale-95">
            <Plus size={19} aria-hidden />
          </button>
          <Button small onClick={() => { tap(); lock(); }}>
            Lock
          </Button>
        </span>
      </div>

      {settings ? (
        <div className="mb-3 rounded-2xl border border-frenz-line p-3.5">
          <p className="text-[13px] font-semibold text-frenz-ink">Lock automatically after</p>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Lock automatically after">
            {TIMEOUTS.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={state.timeoutMinutes === m} onClick={() => void setTimeoutMinutes(m)} className={cn("h-9 rounded-full px-3.5 text-[13px] font-semibold", state.timeoutMinutes === m ? "bg-frenz-ink text-white dark:bg-white dark:text-frenz-ink" : "bg-frenz-fill text-frenz-ink")}>
                {m} min
              </button>
            ))}
          </div>
          <button type="button" onClick={() => { tap(); setSettings(false); setSheet("change"); }} className="mt-3 flex min-h-11 items-center gap-2 text-[14px] font-semibold text-frenz-violet">
            <KeyRound size={16} aria-hidden /> Change PIN
          </button>
        </div>
      ) : null}

      {st && st.limit !== null ? (
        <div className="-mt-1 mb-3 px-1" aria-hidden>
          <div className="h-1.5 overflow-hidden rounded-full bg-frenz-fill">
            <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-violet-600" style={{ width: `${Math.min(100, (st.used / Math.max(1, st.limit)) * 100)}%` }} />
          </div>
        </div>
      ) : null}

      {state.items.length === 0 ? (
        <div className="flex flex-col items-center py-10 text-center">
          <p className="text-[14px] text-frenz-muted">Nothing private yet. Add downloads from your History.</p>
          <div className="mt-4">
            <Button onClick={() => { tap(); setAdding(true); }}>Add from History</Button>
          </div>
        </div>
      ) : (
        <MediaGallery
          items={shown}
          onToggleFavorite={() => undefined}
          onRemove={(id) => void remove(id)}
          onMakePublic={(rec) => void makePublic(rec)}
          openId={openId}
          emptyText="No private items match your search."
        />
      )}
      <AddFromHistory
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(recs) => {
          setAdding(false);
          setAddRecords(recs);
        }}
      />
      {addRecords ? (
        <MoveToPrivate
          records={addRecords}
          onDone={(moved) => {
            setAddRecords(null);
            if (moved > 0) void load();
          }}
        />
      ) : null}
      {sheets}
    </div>
  );
}

const KIND_ICON = { video: Video, image: ImageIcon, audio: FileAudio } as const;

/**
 * Add from History (owner 2026-12-15): inside the unlocked Private tab, pick any of the normal History downloads —
 * the same pictures as History — and move them in. Only finished, ordinary downloads are offered.
 */
function AddFromHistory({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (records: DownloadRecord[]) => void }) {
  const { items } = useHistory();
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!open) setPicked(new Set());
  }, [open]);
  const offered = useMemo(() => items.filter((r) => !r.private && (r.status ?? "completed") === "completed" && !r.aiJobId && r.formatId !== "frenz-ai"), [items]);
  const toggle = (id: string) => {
    tap();
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  const n = picked.size;

  return (
    <GlassSheetShell open={open} onClose={onClose} title="Add from History" defaultHeightVh={86}>
      <div className="frenz-ui px-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        {offered.length === 0 ? (
          <p className="py-10 text-center text-[14px] text-frenz-muted">Your History has nothing to add yet.</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4" role="group" aria-label="Your History">
              {offered.map((r) => {
                const on = picked.has(r.id);
                const KindIcon = KIND_ICON[r.kind] ?? Video;
                return (
                  <button key={r.id} type="button" aria-pressed={on} aria-label={r.title} onClick={() => toggle(r.id)} className={cn("relative aspect-square overflow-hidden rounded-xl bg-frenz-fill active:scale-[0.97]", on && "ring-[3px] ring-frenz-violet")}>
                    <SmartThumb src={r.thumbnail} alt="" className="h-full w-full object-cover" fallback={<DeviceThumb item={r} className="h-full w-full" fallback={<KindIcon className="h-6 w-6" />} />} />
                    <span className={cn("absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white shadow", on ? "bg-frenz-violet text-white" : "bg-black/25")} aria-hidden>
                      {on ? <Check size={14} strokeWidth={3} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="sticky bottom-0 mt-3 bg-gradient-to-t from-white via-white/95 to-transparent pb-1 pt-3 dark:from-frenz-ink dark:via-frenz-ink/95">
              <button type="button" disabled={n === 0} onClick={() => { tap(); onAdd(offered.filter((r) => picked.has(r.id))); }} className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-frenz-ink text-[15px] font-bold text-white active:scale-[0.99] disabled:opacity-40 dark:bg-white dark:text-frenz-ink">
                <Lock size={16} aria-hidden />
                {n === 0 ? "Choose downloads to add" : n === 1 ? "Move 1 to Private" : `Move ${n} to Private`}
              </button>
            </div>
          </>
        )}
      </div>
    </GlassSheetShell>
  );
}

/**
 * Move to Private, started from an item's menu or the Select bar: sign-in check, the PIN created first if there is
 * none (with its confirmation), then the move — each device copy secured in the vault before it is deleted.
 */
export function MoveToPrivate({ records, onDone, container }: { records: DownloadRecord[]; onDone: (moved: number) => void; container?: Element | null }) {
  const [sheet, setSheet] = useState<PinMode | null>(null);
  const started = useRef(false);

  const run = useCallback(async () => {
    const id = toast(records.length > 1 ? `Moving ${records.length} items to Private…` : "Moving to Private…", "loading");
    const r = await moveToPrivate(records, (d, t) => {
      if (t > 1) toast(`Securing ${d} of ${t}…`, "loading", { id });
    });
    if (!r.ok) {
      toast(r.error, "error", { id });
      return onDone(0);
    }
    toast(r.moved === 1 ? "Moved to Private." : `${r.moved} items moved to Private.`, "success", { id });
    onDone(r.moved);
  }, [records, onDone]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void getPrivateState().then((s) => {
      if (!s) {
        toast("Private History isn't available right now. Try again shortly.", "error");
        return onDone(0);
      }
      if (!s.signedIn) {
        toast("Sign in to use Private History.", "info");
        return onDone(0);
      }
      if (!s.vault) {
        toast("Private storage isn't available right now. Try again shortly.", "error");
        return onDone(0);
      }
      if (!s.pinSet) return setSheet("create");
      void run();
    });
  }, [run, onDone]);

  return (
    <>
    {/* /history (the marketing group) has no toast host: without this, every step of the move was invisible. From the
        player (a top-layer <dialog>, `container`) the shell host is hidden behind it, so the steps draw inside. */}
    {container ? <Toaster overlay /> : <Toaster fallback />}
    <PinSheet
      container={container}
      open={sheet !== null}
      mode={sheet ?? "create"}
      onClose={() => { setSheet(null); onDone(0); }}
      onDone={() => {
        setSheet(null);
        toast("Private PIN created.", "success");
        void run();
      }}
    />
    </>
  );
}

function bytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1).replace(/\.0$/, "")} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.max(0, Math.round(n / 1024))} KB`;
}

function Notice({ icon, title, body, children }: { icon: React.ReactNode; title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="frenz-ui flex flex-col items-center px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-frenz-violet/10 text-frenz-violet">{icon}</span>
      <p className="mt-3 text-[16px] font-bold text-frenz-ink">{title}</p>
      <p className="mt-1 max-w-xs text-[14px] text-frenz-muted">{body}</p>
      {children ? <div className="mt-5">{children}</div> : null}
    </div>
  );
}

function Button({ children, onClick, small }: { children: React.ReactNode; onClick: () => void; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("inline-flex items-center justify-center rounded-full bg-frenz-ink font-bold text-white active:scale-95 dark:bg-white dark:text-frenz-ink", small ? "h-9 px-4 text-[13px]" : "h-11 px-6 text-[15px]")}>
      {children}
    </button>
  );
}
