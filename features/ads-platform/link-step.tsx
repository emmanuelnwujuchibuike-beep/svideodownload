"use client";

import { CircleAlert, CircleCheck, Globe, LoaderCircle } from "lucide-react";
import { useState } from "react";

import { AiButton } from "@/features/ai/design/ai-button";
import { checkDestinationUrl } from "@/lib/ads-platform/creative-validation";
import { adMessage } from "@/lib/ads-platform/messages";
import { isSocialDestination } from "@/lib/ads-platform/studio";

import { Notice } from "./advertise-ui";
import type { UploadedCreative } from "./creative-step";

/**
 * A website-only Apps Studio ad (0337, owner 2026-12-03: "user should be able to advertise only website without image or
 * video only on Studio page"). The advertiser types their website; the server reads the site's own preview (picture, title,
 * description) once and the creative is ready — no file to upload. The words can still be edited on the next step.
 */

interface LinkResult {
  creativeId: string;
  mediaUrl: string | null;
  width: number | null;
  height: number | null;
  title: string;
  description: string;
  siteName: string;
  url: string;
}

function normalize(raw: string): string {
  const s = raw.trim();
  return s && !/^[a-z]+:\/\//i.test(s) ? `https://${s}` : s;
}

export function LinkStep({
  current,
  ensureDraft,
  onUploaded,
}: {
  current: UploadedCreative | null;
  ensureDraft: () => Promise<string | null>;
  onUploaded: (c: UploadedCreative, local: null) => void;
}) {
  const [value, setValue] = useState(current?.mediaType === "link" ? (current.site?.url ?? "") : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const url = normalize(value);
  const syntaxOk = checkDestinationUrl(url).status === "valid";
  const social = syntaxOk && isSocialDestination(url);

  const submit = async () => {
    if (!syntaxOk || social || busy) return;
    setBusy(true);
    setError(null);
    const campaignId = await ensureDraft();
    if (!campaignId) return setBusy(false);
    try {
      const res = await fetch("/api/ads/advertiser/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaignId, mediaType: "link", url }) });
      const json = (await res.json().catch(() => null)) as (LinkResult & { message?: string }) | null;
      if (!res.ok || !json) {
        setError(json?.message ?? adMessage("server"));
        return;
      }
      onUploaded(
        {
          id: json.creativeId,
          mediaType: "link",
          mediaUrl: json.mediaUrl ?? "",
          thumbnailUrl: null,
          width: json.width,
          height: json.height,
          durationSeconds: null,
          sizeBytes: null,
          site: { url: json.url, title: json.title, description: json.description, siteName: json.siteName },
        },
        null,
      );
    } catch {
      setError("You appear to be offline. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const ready = current?.mediaType === "link" ? current : null;

  return (
    <div className="mt-4">
      <label htmlFor="ad-site" className="text-[14px] font-semibold">
        Your website or app link
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="ad-site"
          type="url"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="https://yourapp.com"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
          className="h-12 min-w-0 flex-1 rounded-2xl border border-black/10 bg-white px-4 text-[15px] outline-none focus:border-indigo-400 dark:border-white/15 dark:bg-white/[0.04]"
        />
        <AiButton onClick={() => void submit()} disabled={!syntaxOk || social || busy} icon={busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}>
          {busy ? "Reading…" : "Use it"}
        </AiButton>
      </div>
      <p className="mt-1.5 text-[12.5px] text-muted-foreground">We show your site&apos;s own picture, title and description — no image or video needed.</p>
      {social ? (
        <div className="mt-3">
          <Notice icon={CircleAlert} tone="rose">
            {adMessage("studio_social_link")}
          </Notice>
        </div>
      ) : null}
      {error ? (
        <div className="mt-3">
          <Notice icon={CircleAlert} tone="rose">
            {error}
          </Notice>
        </div>
      ) : null}

      {ready && !busy ? (
        <div className="mt-4 overflow-hidden rounded-[1.4rem] bg-white ring-1 ring-inset ring-emerald-200 dark:bg-white/[0.04] dark:ring-emerald-400/25">
          {ready.mediaUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the site's own preview, copied to our bucket
            <img src={ready.mediaUrl} alt="" className="block aspect-[1.91/1] w-full bg-black/5 object-cover" />
          ) : null}
          <div className="flex items-start gap-2 p-3.5">
            <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold">{ready.site?.title ?? "Your website"}</p>
              {ready.site?.description ? <p className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground">{ready.site.description}</p> : null}
              {ready.mediaUrl ? null : <p className="mt-1 text-[12.5px] text-muted-foreground">This site has no preview picture — your ad shows its name, description and link.</p>}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
