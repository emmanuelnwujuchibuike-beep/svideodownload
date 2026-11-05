"use client";

import { ArrowDown, ArrowUp, ExternalLink, LayoutGrid, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import { STUDIO_DESCRIPTION_MAX, STUDIO_MAX_LINKS, STUDIO_TITLE_MAX, type StudioLink } from "@/lib/more-from-studio/links-model";
import { cn } from "@/lib/utils";

type Action =
  | { action: "add"; url: string }
  | { action: "refresh"; id: string }
  | { action: "update"; id: string; title?: string; description?: string; enabled?: boolean }
  | { action: "move"; id: string; direction: "up" | "down" }
  | { action: "remove"; id: string };

/**
 * Admin → Landing → "More from Frenz Studio" (features/more-from-studio/studio-more.tsx is what visitors see). Paste a site's link;
 * the server reads its og:image, title and description once and copies the image to R2. Title and description can be
 * edited, a link can be hidden, reordered, re-read or removed. Every save goes live on the landing and the Download page
 * on the next request.
 */
export function StudioLinksEditor({ initial }: { initial: StudioLink[] }) {
  const [links, setLinks] = useState(initial);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (body: Action, key: string, okText: string) => {
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/studio-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; links?: StudioLink[] };
      if (res.ok && json.links) {
        setLinks(json.links);
        setMsg({ ok: true, text: okText });
        return true;
      }
      setMsg({ ok: false, text: json.error ?? "Couldn't save." });
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(null);
    }
    return false;
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    if (await send({ action: "add", url: url.trim() }, "add", "Added — it's live on the landing and Download page.")) setUrl("");
  };

  return (
    <section className="mt-8 rounded-2xl border border-border p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <LayoutGrid className="h-5 w-5 text-primary" aria-hidden /> More from Frenz Studio
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Links to your other sites, shown in a sheet from the &ldquo;More from Frenz Studio&rdquo; button under the paste
        box. Paste a link and its preview image, title and description are read from the site. With no links, the
        button is hidden. Up to {STUDIO_MAX_LINKS}.
      </p>

      <form onSubmit={add} className="mt-4 flex gap-2">
        <input
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://converteasy.app"
          aria-label="Site link"
          className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm"
          disabled={busy !== null || links.length >= STUDIO_MAX_LINKS}
        />
        <button
          type="submit"
          disabled={busy !== null || !url.trim() || links.length >= STUDIO_MAX_LINKS}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {busy === "add" ? "Reading site…" : "Add"}
        </button>
      </form>

      {msg ? <p className={cn("mt-3 text-sm", msg.ok ? "text-emerald-600" : "text-destructive")}>{msg.text}</p> : null}

      <ul className="mt-4 flex flex-col gap-3">
        {links.map((link, i) => (
          <LinkRow
            key={`${link.id}-${link.title}-${link.description}`}
            link={link}
            first={i === 0}
            last={i === links.length - 1}
            busy={busy}
            send={send}
          />
        ))}
      </ul>
    </section>
  );
}

function LinkRow({
  link,
  first,
  last,
  busy,
  send,
}: {
  link: StudioLink;
  first: boolean;
  last: boolean;
  busy: string | null;
  send: (body: Action, key: string, okText: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(link.title);
  const [description, setDescription] = useState(link.description);
  const dirty = title !== link.title || description !== link.description;
  const locked = busy !== null;
  const iconBtn = "flex h-8 w-8 items-center justify-center rounded-lg border border-border disabled:opacity-40";

  return (
    <li className={cn("overflow-hidden rounded-xl border border-border", !link.enabled && "opacity-60")}>
      <div className="flex gap-3 p-3">
        {link.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin preview of an og:image
          <img src={link.image} alt="" className="h-[63px] w-[120px] shrink-0 rounded-lg bg-muted object-cover" />
        ) : (
          <div className="flex h-[63px] w-[120px] shrink-0 items-center justify-center rounded-lg bg-muted text-xs text-muted-foreground">
            No image
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <input
            value={title}
            maxLength={STUDIO_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Title"
            className="w-full rounded-lg border border-border bg-background px-2 py-1 text-sm font-semibold"
          />
          <textarea
            value={description}
            maxLength={STUDIO_DESCRIPTION_MAX}
            onChange={(e) => setDescription(e.target.value)}
            aria-label="Description"
            rows={2}
            className="w-full resize-none rounded-lg border border-border bg-background px-2 py-1 text-xs"
          />
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary">
            {link.url} <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-3 py-2">
        <label className="mr-auto inline-flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={link.enabled}
            disabled={locked}
            onChange={(e) => void send({ action: "update", id: link.id, enabled: e.target.checked }, link.id, e.target.checked ? "Shown." : "Hidden from visitors.")}
          />
          Shown to visitors
        </label>
        {dirty ? (
          <button
            type="button"
            disabled={locked}
            onClick={() => void send({ action: "update", id: link.id, title, description }, link.id, "Saved.")}
            className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-60"
          >
            Save text
          </button>
        ) : null}
        <button type="button" aria-label="Move up" disabled={locked || first} onClick={() => void send({ action: "move", id: link.id, direction: "up" }, link.id, "Moved.")} className={iconBtn}>
          <ArrowUp className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" aria-label="Move down" disabled={locked || last} onClick={() => void send({ action: "move", id: link.id, direction: "down" }, link.id, "Moved.")} className={iconBtn}>
          <ArrowDown className="h-4 w-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Read the preview again from the site"
          title="Read the preview again from the site"
          disabled={locked}
          onClick={() => void send({ action: "refresh", id: link.id }, `r-${link.id}`, "Preview updated from the site.")}
          className={iconBtn}
        >
          <RefreshCw className={cn("h-4 w-4", busy === `r-${link.id}` && "animate-spin")} aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Remove"
          disabled={locked}
          onClick={() => {
            if (window.confirm(`Remove ${link.title}?`)) void send({ action: "remove", id: link.id }, link.id, "Removed.");
          }}
          className={cn(iconBtn, "text-destructive")}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </li>
  );
}
