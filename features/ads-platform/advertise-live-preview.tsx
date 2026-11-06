"use client";

import { ImageUp, Play } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * The Advertise page's live mockup (owner, 2026-11-06): how an ad looks in the Feed and in Reels, updating as they type.
 * Nothing leaves the browser: the picture is a local object URL, and nothing here is saved. The real upload, with its
 * checks, happens in the campaign form.
 */
const SAMPLE = { name: "Your business", headline: "Your headline goes here", text: "Say what you offer, in a line or two." };

export function AdvertiseLivePreview() {
  const [name, setName] = useState("");
  const [headline, setHeadline] = useState("");
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);

  useEffect(() => () => {
    if (image) URL.revokeObjectURL(image);
  }, [image]);

  const shown = { name: name.trim() || SAMPLE.name, headline: headline.trim() || SAMPLE.headline, text: text.trim() || SAMPLE.text };
  const field = "min-h-[3rem] w-full rounded-2xl border border-border bg-card px-3.5 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="space-y-3">
        <label className="flex min-h-[3rem] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card px-3 text-[14px] font-semibold">
          <ImageUp className="h-4 w-4 text-indigo-600" aria-hidden />
          {image ? "Change your picture" : "Try your picture"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setImage(URL.createObjectURL(f));
            }}
          />
        </label>
        <input aria-label="Business name" placeholder="Business name" maxLength={40} className={field} value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Headline" placeholder="Headline" maxLength={60} className={field} value={headline} onChange={(e) => setHeadline(e.target.value)} />
        <textarea aria-label="Description" placeholder="Description" maxLength={120} rows={2} className={`${field} py-3`} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="text-[12.5px] leading-snug text-muted-foreground">This is only a preview, and nothing is uploaded or saved.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <figure className="min-w-0">
          <figcaption className="mb-1.5 text-[12px] font-semibold text-muted-foreground">In the Feed</figcaption>
          <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-inset ring-border">
            <div className="flex items-center gap-2 p-2.5">
              <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-[12px] font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200">{shown.name[0]?.toUpperCase()}</span>
              <span className="min-w-0">
                <span className="block truncate text-[12px] font-semibold">{shown.name}</span>
                <span className="block text-[10.5px] text-muted-foreground">Sponsored</span>
              </span>
            </div>
            <Picture image={image} className="aspect-[1.6]" />
            <div className="p-2.5">
              <p className="line-clamp-2 text-[12.5px] font-semibold leading-snug">{shown.headline}</p>
              <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">{shown.text}</p>
            </div>
          </div>
        </figure>

        <figure className="min-w-0">
          <figcaption className="mb-1.5 text-[12px] font-semibold text-muted-foreground">In Reels</figcaption>
          <div className="relative aspect-[9/16] overflow-hidden rounded-2xl bg-black">
            <Picture image={image} className="absolute inset-0 h-full" dark />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-2.5 pt-8 text-white">
              <p className="truncate text-[11.5px] font-semibold">{shown.name} · Sponsored</p>
              <p className="mt-0.5 line-clamp-2 text-[12px] font-semibold leading-snug">{shown.headline}</p>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-white/80">{shown.text}</p>
            </div>
          </div>
        </figure>
      </div>
    </div>
  );
}

function Picture({ image, className, dark }: { image: string | null; className: string; dark?: boolean }) {
  if (image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for the image optimizer to do
      <img src={image} alt="" className={`${className} w-full object-cover`} />
    );
  }
  return (
    <div aria-hidden className={`${className} flex w-full items-center justify-center ${dark ? "bg-neutral-800 text-white/50" : "bg-muted text-muted-foreground"}`}>
      <Play className="h-6 w-6" />
    </div>
  );
}
