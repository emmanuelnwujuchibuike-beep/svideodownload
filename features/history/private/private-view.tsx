"use client";

import { FileAudio, Image as ImageIcon, KeyRound, Lock, LockOpen, Settings2, Video } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MediaGallery } from "@/features/history/media-gallery";
import { toast } from "@/features/ui/toast";
import { haptic } from "@/lib/motion/haptics";
import { playSound } from "@/lib/notifications/sound-fx";
import { cn } from "@/lib/utils";
import type { DownloadRecord } from "@/types";

import { asRecord, deletePrivate, forgetPrivateLocally, getPrivateState, lockPrivateNow, moveToPrivate, privateAction, type PrivateState, returnToHistory } from "./client";
import { type PinMode, PinSheet } from "./pin-sheet";

/**
 * The History page's PRIVATE filter (owner 2026-12-15, migration 0354). Lives inside History — no new page.
 *
 * LOCKED: each private item is a lock tile — its name and type, never a picture or a link (the server sends none).
 * Tapping one asks for the PIN, then opens it. UNLOCKED: the same gallery and player as History, fed from the server's
 * private list; nothing is kept on the device. It locks again after the member's inactivity timeout, when the app has
 * been in the background that long, on Lock, and on sign-out — and the server enforces every one of those itself.
 */

function tap() {
  haptic("light");
  playSound("tap");
}

const KIND_ICON: Record<string, typeof Video> = { video: Video, image: ImageIcon, audio: FileAudio };
const TIMEOUTS = [1, 5, 15, 30, 60] as const;

export function PrivateView({ query }: { query: string }) {
  const [state, setState] = useState<PrivateState | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<PinMode | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);

  const load = useCallback(async () => {
    const s = await getPrivateState();
    if (!s) return setFailed(true);
    setFailed(false);
    setState(s);
    // anything private that this device still lists (made private on another device) leaves it now
    if (s.items.length) void forgetPrivateLocally(s.items);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const lock = useCallback(() => {
    lockPrivateNow();
    setOpenId(null);
    setState((s) => (s ? { ...s, unlocked: false, items: s.items.map(({ id, match, title, kind, platform, createdAt }) => ({ id, match, title, kind, platform, createdAt })) } : s));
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
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? records.filter((r) => r.title.toLowerCase().includes(q) || r.platformName.toLowerCase().includes(q)) : records), [records, q]);
  const lockedShown = useMemo(() => (state && !state.unlocked ? state.items.filter((i) => !q || i.title.toLowerCase().includes(q)) : []), [state, q]);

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
  };

  const makePublic = async (rec: DownloadRecord) => {
    const r = await returnToHistory([rec]);
    if (!r.ok) return r.status === 401 ? (lock(), setSheet("unlock")) : void toast(r.error, "error");
    toast("Back in History.", "success");
    setState((s) => (s ? { ...s, items: s.items.filter((i) => `private:${i.id}` !== rec.id) } : s));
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

  return (
    <div className="frenz-ui">
      {/* the bar: what is here, locked or open, and the controls */}
      <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-frenz-fill px-3.5 py-2.5">
        <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-semibold text-frenz-ink">
          {state.unlocked ? <LockOpen size={16} className="shrink-0 text-frenz-violet" aria-hidden /> : <Lock size={16} className="shrink-0 text-frenz-violet" aria-hidden />}
          <span className="truncate">
            {state.items.length} private · {state.unlocked ? `locks after ${state.timeoutMinutes} min` : "locked"}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {state.unlocked ? (
            <>
              <button type="button" aria-label="Private History settings" aria-expanded={settings} onClick={() => { tap(); setSettings((v) => !v); }} className="flex h-9 w-9 items-center justify-center rounded-full text-frenz-ink active:scale-95">
                <Settings2 size={18} aria-hidden />
              </button>
              <Button small onClick={() => { tap(); lock(); }}>
                Lock
              </Button>
            </>
          ) : (
            <Button small onClick={() => { tap(); setSheet("unlock"); }}>
              Unlock
            </Button>
          )}
        </span>
      </div>

      {state.unlocked && settings ? (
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

      {state.items.length === 0 ? (
        <p className="py-10 text-center text-[14px] text-frenz-muted">Nothing private yet. Choose Move to Private on any download.</p>
      ) : state.unlocked ? (
        <MediaGallery
          items={shown}
          onToggleFavorite={() => undefined}
          onRemove={(id) => void remove(id)}
          onMakePublic={(rec) => void makePublic(rec)}
          openId={openId}
          emptyText="No private items match your search."
        />
      ) : (
        <ul className="grid grid-cols-3 gap-1.5" aria-label="Private items (locked)">
          {lockedShown.map((i) => {
            const Kind = KIND_ICON[i.kind] ?? Video;
            return (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => { tap(); setOpenId(`private:${i.id}`); setSheet("unlock"); }}
                  aria-label={`${i.title || "Private item"}, locked. Enter your PIN to open.`}
                  className="flex aspect-[3/4] w-full flex-col justify-between rounded-lg bg-frenz-fill p-2 text-left active:scale-[0.98]"
                >
                  <span className="flex items-center justify-between">
                    <span className="flex h-6 items-center gap-1 rounded-full bg-frenz-ink/80 px-2 text-[10.5px] font-semibold text-white dark:bg-white/20">
                      <Lock className="h-3 w-3" aria-hidden /> Private
                    </span>
                    <Kind className="h-4 w-4 text-frenz-muted" aria-hidden />
                  </span>
                  <span className="line-clamp-3 text-[12px] font-semibold leading-snug text-frenz-ink">{i.title || "Private item"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {sheets}
    </div>
  );
}

/**
 * Move to Private, started from an item's menu or the Select bar: sign-in check, the PIN created first if there is
 * none (with its confirmation), then the move — each device copy secured in the vault before it is deleted.
 */
export function MoveToPrivate({ records, onDone }: { records: DownloadRecord[]; onDone: (moved: number) => void }) {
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
    <PinSheet
      open={sheet !== null}
      mode={sheet ?? "create"}
      onClose={() => { setSheet(null); onDone(0); }}
      onDone={() => {
        setSheet(null);
        toast("Private PIN created.", "success");
        void run();
      }}
    />
  );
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
