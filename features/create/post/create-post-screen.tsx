"use client";

import { ChevronLeft, ChevronRight, Lightbulb, Loader2, Plus, X } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { BottomSheet } from "@/features/ui/bottom-sheet";
import { toast } from "@/features/ui/toast";
import { AUDIENCES, CAPTION_MAX, MAX_ITEMS, mediaProblem, type Audience, type MediaKind } from "@/lib/compose/rules";
import { markJustPublished } from "@/lib/social/just-published";
import { cn } from "@/lib/utils";

import { CaptionEditor } from "./caption-editor";
import { composeApi, ComposeApiError } from "./compose-api";
import { useCompose } from "./use-compose";

const AUDIENCE_LABEL: Record<Audience, string> = {
  public: "Public",
  frenz: "Frenz",
  close_friends: "Close friends",
  subscribers: "Subscribers",
  only_me: "Only me",
};

const kindOf = (f: File): MediaKind => (f.type === "image/gif" ? "gif" : f.type.startsWith("video/") ? "video" : "image");

/** /create/post - the new Create Post screen over the draft API (design/create-post.html). White ground, no blur. */
export function CreatePostScreen({ displayName, avatarUrl }: { displayName: string; avatarUrl: string | null }) {
  const router = useRouter();
  const c = useCompose();
  const pick = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<null | "audience" | "schedule" | "ideas" | "leave">(null);
  const [busy, setBusy] = useState(false);
  const [ideas, setIdeas] = useState<{ text: string; style: string }[] | null>(null);
  const [seed, setSeed] = useState(0);

  const caption = c.fields.caption ?? "";
  const audience = (c.fields.audience ?? "public") as Audience;
  const notReady = c.opening || !c.draft;
  const stillUploading = c.uploading.length > 0;
  const canPost = !notReady && !busy && !stillUploading && c.failed.length === 0 && (c.jobs.length > 0 || caption.trim().length > 0);

  const onFiles = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    const ok: File[] = [];
    for (const f of files) {
      const why = mediaProblem({ kind: kindOf(f), mime: f.type, sizeBytes: f.size });
      if (why) toast(why, "error");
      else ok.push(f);
    }
    if (ok.length) void c.addFiles(ok);
    if (pick.current) pick.current.value = "";
  };

  const move = (i: number, d: -1 | 1) => {
    const ids = c.jobs.map((j) => j.localId);
    const k = i + d;
    if (k < 0 || k >= ids.length) return;
    [ids[i], ids[k]] = [ids[k]!, ids[i]!];
    void c.reorder(ids);
  };

  const post = async () => {
    setBusy(true);
    try {
      const r = await c.publish();
      /*
        Your post, on top of the feed (owner, 2026-11-27: "since the new create post system, posts made don't show at
        the top of the feed after uploading"). The old composers mark the new post (lib/social/just-published.ts) and
        the Home feed reloads page 0 with it hoisted — this screen never did. A scheduled post isn't live yet.
      */
      if (r.status !== "scheduled") markJustPublished(r.postId);
      toast(r.status === "scheduled" ? "Post scheduled" : "Posted", "success");
      router.replace("/home");
      router.refresh();
    } catch (e) {
      toast(e instanceof ComposeApiError ? e.message : "Couldn't post. Try again.", "error");
      setBusy(false);
    }
  };

  const close = () => (c.hasContent ? setSheet("leave") : router.back());

  const loadIdeas = async (next: number) => {
    if (!c.draft) return;
    setSheet("ideas");
    setIdeas(null);
    setSeed(next);
    try {
      setIdeas(await composeApi.captions(c.draft.id, next));
    } catch {
      setIdeas([]);
    }
  };

  const toggles: { key: "allowComments" | "allowSaving" | "allowRemix"; label: string }[] = [
    { key: "allowComments", label: "Allow comments" },
    { key: "allowSaving", label: "Allow saving" },
    { key: "allowRemix", label: "Allow remix" },
  ];

  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-white text-neutral-900" role="dialog" aria-label="Create post">
      {/*
        Owner, 2026-11-27 (screenshot, installed app): the X / New post / Post row sat under the clock and battery.
        `h-14` and the safe-area padding were on ONE box, so on an iPhone (inset ≈ 47–59 px) the padding ate the 56 px
        and the buttons were pushed up into the status bar. The padding now sits ABOVE a full 56 px row.
      */}
      <header className="flex min-h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center justify-between px-3 pt-[env(safe-area-inset-top)]">
        <button type="button" onClick={close} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-neutral-100">
          <X className="h-6 w-6" />
        </button>
        <div className="text-[17px] font-semibold">New post</div>
        <button
          type="button"
          onClick={post}
          disabled={!canPost}
          className="flex h-10 min-w-[72px] items-center justify-center rounded-full bg-[#0A84FF] px-4 text-[15px] font-semibold text-white disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : c.fields.scheduledAt ? "Schedule" : "Post"}
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+24px)]">
        <div className="flex items-center gap-3 py-2">
          {avatarUrl ? (
            <Image src={avatarUrl} alt="" width={44} height={44} className="h-11 w-11 rounded-full object-cover" unoptimized />
          ) : (
            <div className="h-11 w-11 rounded-full bg-neutral-200" />
          )}
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{displayName}</div>
            <button type="button" onClick={() => setSheet("audience")} className="mt-0.5 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[12px] font-medium">
              {AUDIENCE_LABEL[audience]} ▾
            </button>
          </div>
          <span className="ml-auto text-[12px] text-neutral-500" aria-live="polite">
            {c.save === "saving" ? "Saving…" : c.save === "saved" ? "Saved" : c.save === "offline" ? "Offline - kept on this phone" : ""}
          </span>
        </div>

        <CaptionEditor
          value={caption}
          onChange={(v) => c.update({ caption: v.slice(0, CAPTION_MAX) })}
          firstName={displayName.split(" ")[0] ?? displayName}
          onIdeas={() => void loadIdeas(0)}
          onGif={() => toast("GIFs are added from the media picker", "info")}
        />

        <div className="mt-3 flex gap-3 overflow-x-auto pb-2">
          {c.jobs.map((j, i) => (
            <div key={j.localId} className="relative h-40 w-32 shrink-0 overflow-hidden rounded-2xl bg-neutral-100">
              {j.kind === "video" ? (
                <video src={j.preview} muted playsInline className="h-full w-full object-cover" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={j.preview} alt="" className="h-full w-full object-cover" />
              )}
              {j.status !== "done" && (
                <div className="absolute inset-x-0 bottom-0 bg-black/50 px-2 py-1 text-center text-[11px] text-white">
                  {j.status === "failed" ? (
                    <button type="button" onClick={() => c.uploader.retry(j.localId)}>
                      Retry
                    </button>
                  ) : (
                    `${Math.round(j.progress * 100)}%`
                  )}
                </div>
              )}
              <button type="button" aria-label="Remove" onClick={() => void c.uploader.remove(j.localId)} className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
                <X className="h-4 w-4" />
              </button>
              {c.jobs.length > 1 && (
                <div className="absolute left-1 top-1 flex gap-1">
                  <button type="button" aria-label="Move earlier" disabled={i === 0} onClick={() => move(i, -1)} className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-30">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label="Move later" disabled={i === c.jobs.length - 1} onClick={() => move(i, 1)} className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-30">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
          {c.jobs.length < MAX_ITEMS && (
            <button type="button" onClick={() => pick.current?.click()} className="flex h-40 w-32 shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-neutral-300 text-[13px] text-neutral-600">
              <Plus className="h-6 w-6" />
              Photos / videos
            </button>
          )}
        </div>
        <input ref={pick} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,video/mp4,video/quicktime" className="hidden" onChange={(e) => onFiles(e.target.files)} />
        {stillUploading && (
          <p className="text-[12px] text-neutral-500">
            Uploading {Math.round(c.overall * 100)}%{c.etaSeconds ? ` · about ${c.etaSeconds}s left` : ""} - you can keep writing.
          </p>
        )}

        <div className="mt-4 divide-y divide-neutral-100 rounded-2xl border border-neutral-100">
          <button type="button" onClick={() => void loadIdeas(seed)} className="flex w-full items-center gap-2 px-4 py-3.5 text-left text-[15px]">
            <Lightbulb className="h-5 w-5" /> Caption ideas
          </button>
          <button type="button" onClick={() => setSheet("schedule")} className="flex w-full items-center justify-between px-4 py-3.5 text-left text-[15px]">
            <span>Schedule</span>
            <span className="text-[13px] text-neutral-500">{c.fields.scheduledAt ? new Date(c.fields.scheduledAt).toLocaleString() : "Post now"}</span>
          </button>
          {toggles.map((t) => (
            <label key={t.key} className="flex items-center justify-between px-4 py-3.5 text-[15px]">
              {t.label}
              <input type="checkbox" className="h-5 w-5" checked={c.fields[t.key] !== false} onChange={(e) => c.update({ [t.key]: e.target.checked })} />
            </label>
          ))}
          {/* owner 2026-12-19: covered for anyone who hasn't turned mature posts on. Sexual content is never allowed. */}
          <label className="flex items-center justify-between gap-3 px-4 py-3.5 text-[15px]">
            <span className="min-w-0">
              Mature content
              <span className="block text-[12px] text-neutral-500">Non-sexual nudity, suggestive or violent. Covered for people who haven&apos;t turned mature posts on.</span>
            </span>
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={c.fields.mature === true} onChange={(e) => c.update({ mature: e.target.checked })} />
          </label>
        </div>
      </div>

      <BottomSheet open={sheet === "audience"} onClose={() => setSheet(null)} title="Who can see this?">
        <div className="px-3 pb-2">
          {AUDIENCES.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => {
                c.update({ audience: a });
                setSheet(null);
              }}
              className={cn("flex w-full items-center justify-between rounded-xl px-3 py-3.5 text-[16px]", a === audience && "bg-neutral-100 font-semibold")}
            >
              {AUDIENCE_LABEL[a]}
              {a === audience && "✓"}
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        open={sheet === "schedule"}
        onClose={() => setSheet(null)}
        title="Schedule"
        footer={
          <button
            type="button"
            onClick={() => {
              c.update({ scheduledAt: null });
              setSheet(null);
            }}
            className="h-12 w-full rounded-full bg-neutral-100 text-[15px] font-semibold"
          >
            Post now instead
          </button>
        }
      >
        <div className="px-5 pb-3">
          <input
            type="datetime-local"
            className="h-12 w-full rounded-xl border border-neutral-200 px-3 text-[16px]"
            onChange={(e) => {
              const d = new Date(e.target.value);
              if (!Number.isNaN(d.getTime())) c.update({ scheduledAt: d.toISOString() });
            }}
          />
        </div>
      </BottomSheet>

      <BottomSheet
        open={sheet === "ideas"}
        onClose={() => setSheet(null)}
        title="Caption ideas"
        footer={
          <button type="button" onClick={() => void loadIdeas(seed + 1)} className="h-12 w-full rounded-full bg-neutral-100 text-[15px] font-semibold">
            More ideas
          </button>
        }
      >
        <div className="space-y-2 px-5 pb-3">
          {ideas === null && <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
          {ideas?.length === 0 && <p className="text-[14px] text-neutral-500">Add a photo or video first, then try again.</p>}
          {ideas?.map((i) => (
            <button
              key={i.text}
              type="button"
              onClick={() => {
                c.update({ caption: i.text.slice(0, CAPTION_MAX) });
                setSheet(null);
              }}
              className="w-full rounded-xl border border-neutral-200 px-4 py-3 text-left text-[15px]"
            >
              {i.text}
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet open={sheet === "leave"} onClose={() => setSheet(null)} title="Save this post?" subtitle="Your draft is kept for when you come back.">
        <div className="space-y-2 px-5 pb-3">
          <button
            type="button"
            onClick={() => {
              void c.flush();
              router.back();
            }}
            className="h-12 w-full rounded-full bg-[#0A84FF] text-[15px] font-semibold text-white"
          >
            Keep draft
          </button>
          <button
            type="button"
            onClick={() => {
              void c.discard();
              router.back();
            }}
            className="h-12 w-full rounded-full bg-neutral-100 text-[15px] font-semibold text-red-600"
          >
            Discard
          </button>
        </div>
      </BottomSheet>

      {c.resumable && (
        <BottomSheet open onClose={() => void c.continueDraft()} title="Continue your draft?" subtitle="You left a post unfinished.">
          <div className="space-y-2 px-5 pb-3">
            <button type="button" onClick={() => void c.continueDraft()} className="h-12 w-full rounded-full bg-[#0A84FF] text-[15px] font-semibold text-white">
              Continue
            </button>
            <button type="button" onClick={() => void c.startNew()} className="h-12 w-full rounded-full bg-neutral-100 text-[15px] font-semibold">
              Start new
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
