"use client";

import { AtSign, Hash, PenLine } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { CAPTION_MAX } from "@/lib/compose/rules";
import { cn } from "@/lib/utils";

import { searchPeople, searchTags, type PersonHit } from "./compose-api";

/**
 * The caption (design/create-post.html `.caption`; brief §2.1.3). The visible text is a MIRROR drawn under a transparent
 * textarea, so #hashtags and @mentions show in brand purple while typing and the caret stays native. After an @ or # the
 * popover searches (200 ms after the last key): people the member follows first, tags by use, and the trending tags when
 * only # is typed. Choosing one puts it in with a space after.
 *
 * The caption-ideas pill uses a pen, never the AI star (owner's standing rule).
 */
type Token = { kind: "@" | "#"; query: string; start: number; end: number };
const TOKEN_RE = /(^|[\s(])([@#])([\p{L}\p{M}\p{N}_.]{0,50})$/u;
const SPLIT_RE = /([#@][\p{L}\p{M}\p{N}_.]+)/gu;

export function CaptionEditor({
  value,
  onChange,
  firstName,
  onIdeas,
  onGif,
}: {
  value: string;
  onChange: (v: string) => void;
  firstName: string;
  onIdeas: () => void;
  onGif: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [token, setToken] = useState<Token | null>(null);
  const [people, setPeople] = useState<PersonHit[]>([]);
  const [tags, setTags] = useState<{ tag: string; post_count: number }[]>([]);

  // grow with the text
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(76, el.scrollHeight)}px`;
  }, [value]);

  const readToken = () => {
    const el = input.current;
    if (!el) return setToken(null);
    const caret = el.selectionStart ?? value.length;
    const m = TOKEN_RE.exec(value.slice(0, caret));
    if (!m) return setToken(null);
    const start = caret - m[3]!.length - 1;
    setToken({ kind: m[2] as "@" | "#", query: m[3]!, start, end: caret });
  };

  useEffect(() => {
    if (!token) {
      setPeople([]);
      setTags([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      if (token.kind === "@") void searchPeople(token.query).then((r) => alive && setPeople(r));
      else void searchTags(token.query).then((r) => alive && setTags(r));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [token]);

  const insertAt = (text: string, from: number, to: number) => {
    const next = `${value.slice(0, from)}${text}${value.slice(to)}`.slice(0, CAPTION_MAX);
    onChange(next);
    setToken(null);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      const at = Math.min(next.length, from + text.length);
      el.focus();
      el.setSelectionRange(at, at);
    });
  };
  const choose = (s: string) => token && insertAt(`${token.kind}${s} `, token.start, token.end);
  const insertSigil = (sigil: "@" | "#") => {
    const el = input.current;
    const at = el?.selectionStart ?? value.length;
    const before = value.slice(0, at);
    insertAt(`${before && !/\s$/.test(before) ? " " : ""}${sigil}`, at, el?.selectionEnd ?? at);
    requestAnimationFrame(readToken);
  };

  const left = CAPTION_MAX - value.length;
  const C = 2 * Math.PI * 10.5;
  const showList = token && (token.kind === "@" ? people.length > 0 : tags.length > 0);

  return (
    <section className="relative px-5 pt-3">
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-0 whitespace-pre-wrap break-words text-[18px] font-medium leading-[1.5] tracking-[-0.005em] text-[#0E0E12] dark:text-white">
          {value.split(SPLIT_RE).map((part, i) =>
            /^[#@]/.test(part) ? (
              <span key={i} className="font-bold text-[#7B5CF0]">
                {part}
              </span>
            ) : (
              <span key={i}>{part}</span>
            ),
          )}
          {/* keeps a trailing newline's height, as the textarea does */}
          {value.endsWith("\n") ? " " : null}
        </div>
        <textarea
          ref={input}
          value={value}
          rows={2}
          maxLength={CAPTION_MAX}
          aria-label="Caption"
          placeholder={`What's on your mind, ${firstName}?`}
          onChange={(e) => {
            onChange(e.target.value);
            requestAnimationFrame(readToken);
          }}
          onKeyUp={readToken}
          onClick={readToken}
          onBlur={() => setTimeout(() => setToken(null), 150)}
          className="relative block min-h-[76px] w-full resize-none overflow-hidden whitespace-pre-wrap break-words border-0 bg-transparent p-0 text-[18px] font-medium leading-[1.5] tracking-[-0.005em] text-transparent caret-[#7B5CF0] outline-none placeholder:font-medium placeholder:text-[#A6A6B2]"
        />
      </div>

      {showList ? (
        <div role="listbox" aria-label={token!.kind === "@" ? "People" : "Hashtags"} className="mt-2.5 overflow-hidden rounded-2xl border border-[#ECEBF2] bg-white shadow-[0_12px_32px_-18px_rgba(40,30,90,.18)] dark:border-white/10 dark:bg-neutral-900">
          {token!.kind === "@"
            ? people.map((p) => (
                <button key={p.id} type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p.handle)} className="flex min-h-[48px] w-full items-center gap-2.5 px-3.5 py-2 text-left active:bg-[#F4F3F8]">
                  {p.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a member's avatar, already a sized render
                    <img src={p.avatar_url} alt="" className="h-[30px] w-[30px] rounded-full object-cover" />
                  ) : (
                    <span className="grid h-[30px] w-[30px] place-items-center rounded-full bg-[#7B5CF0] text-[12px] font-extrabold text-white">{(p.display_name ?? p.handle)[0]?.toUpperCase()}</span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold">{p.display_name ?? p.handle}</span>
                    <span className="block truncate text-[12px] font-semibold text-[#8A8A96]">@{p.handle}{p.followed ? " · Following" : ""}</span>
                  </span>
                </button>
              ))
            : tags.map((t) => (
                <button key={t.tag} type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(t.tag)} className="flex min-h-[48px] w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left active:bg-[#F4F3F8]">
                  <span className="truncate text-[14px] font-semibold">#{t.tag}</span>
                  <span className="shrink-0 text-[12px] font-semibold text-[#8A8A96]">{t.post_count.toLocaleString("en-US")} posts</span>
                </button>
              ))}
        </div>
      ) : null}

      <div className="mt-2.5 flex items-center gap-1.5">
        <button type="button" onClick={onIdeas} className="inline-flex h-[34px] shrink-0 items-center gap-[7px] whitespace-nowrap rounded-full bg-[linear-gradient(135deg,#5B5BF0_0%,#7B5CF0_45%,#C25CF0_100%)] pl-[11px] pr-[13px] text-[13px] font-bold text-white shadow-[0_8px_18px_-10px_rgba(123,92,240,.8)]">
          <PenLine className="h-4 w-4" aria-hidden /> AI caption
        </button>
        <button type="button" aria-label="Add a hashtag" onClick={() => insertSigil("#")} className="inline-flex h-[34px] min-w-[40px] shrink-0 items-center justify-center rounded-full bg-[#F4F3F8] px-[11px] text-[#4A4A55] dark:bg-white/10 dark:text-white/80">
          <Hash className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" aria-label="Mention someone" onClick={() => insertSigil("@")} className="inline-flex h-[34px] min-w-[40px] shrink-0 items-center justify-center rounded-full bg-[#F4F3F8] px-[11px] text-[#4A4A55] dark:bg-white/10 dark:text-white/80">
          <AtSign className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" aria-label="Add a GIF" onClick={onGif} className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-[#F4F3F8] px-[11px] text-[13px] font-bold text-[#4A4A55] dark:bg-white/10 dark:text-white/80">
          GIF
        </button>
        <span className="flex-1" />
        <span aria-live="polite" className={cn("min-w-[30px] text-right text-[12px] font-bold tabular-nums", left < 100 ? "text-[#E5484D]" : "text-[#8A8A96]")}>
          {left}
        </span>
        <svg aria-hidden viewBox="0 0 26 26" className="h-[26px] w-[26px] shrink-0 -rotate-90">
          <circle cx="13" cy="13" r="10.5" fill="none" strokeWidth="2.6" className="stroke-[#ECEBF2] dark:stroke-white/10" />
          <circle cx="13" cy="13" r="10.5" fill="none" strokeWidth="2.6" strokeLinecap="round" stroke={left < 100 ? "#E5484D" : "#7B5CF0"} strokeDasharray={C} strokeDashoffset={C * (1 - value.length / CAPTION_MAX)} className="transition-[stroke-dashoffset] duration-200" />
        </svg>
      </div>
    </section>
  );
}
