"use client";

import { Camera, ImagePlus, Loader2 } from "lucide-react";
import { useRef, useState } from "react";

import { ImageCropper } from "@/components/social/image-cropper";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * The exported long edge of a profile photo and a cover (owner, 2026-12-17, with a screenshot of a blurry photo opened
 * full-screen: "users profile picture must view in high quality when clicked, and never reduce user profile picture or
 * cover picture quality, the images can be compressed for the size but not the quality"). Both used to leave the
 * cropper at 512 px — a 512 px cover stretched across a 1290 px phone screen, and a 512 px photo opened at ~560 CSS px
 * on a 3× screen. Now: a photo sharp at full-screen width, a cover sharp edge to edge on a retina phone and a laptop.
 * Still a JPEG at 0.9 (compressed for size, not quality), and never larger than the cropped region itself
 * (image-cropper.tsx never upscales). Small avatars everywhere else are served at their shown size through the image
 * renderer (lib/media/avatar-url.ts), so the bigger original costs list rows nothing.
 */
const PROFILE_EXPORT_EDGE = { avatar: 1440, banner: 2560 } as const;

/**
 * Upload an image from the device (gallery/camera on mobile) straight to
 * Supabase Storage (bucket `media`, user-scoped folder). Returns the public URL.
 * Two shapes: round avatar, or wide banner. Accessible + shows progress/errors.
 */
export function ImageUpload({
  kind,
  value,
  onChange,
  className,
  aspect,
  outputLongEdge,
  tone = "brand",
}: {
  /**
   * The empty avatar's look. `brand` (default): the blue disc. `paper`: the welcome notebook's (owner, 2026-12-12: "a
   * colour that matches the background with a gold ring round") — the page's paper colour inside a brushed-gold ring.
   */
  tone?: "brand" | "paper";
  kind: "avatar" | "banner";
  value: string | null;
  onChange: (url: string) => void;
  className?: string;
  /**
   * Width ÷ height of the frame the operator crops in — and therefore of the
   * file that gets uploaded, because the crop is baked into the bytes.
   *
   * 🔴 Pass the aspect of the box the image will actually RENDER in. Leaving it
   * to the default means cropping to 16:9 and then hoping the destination is
   * 16:9 too; when it is not, the render site has to either cut the picture or
   * letterbox it, and both were reported as bugs on the landing page (see
   * LANDING_IMAGE_ASPECT in lib/landing/settings.ts for the full history).
   *
   * Defaults preserve the original behaviour: a square avatar, a 16:9 cover.
   */
  aspect?: number;
  /** Exported long edge. Raise it for slots that render bigger than an avatar. */
  outputLongEdge?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /*
    The chosen file waits here until it has been FRAMED.

    Previously the picker uploaded the original bytes straight through, so how a
    photo sat in the circle was decided by `object-cover` at whatever size each
    surface happened to render — a different crop in the header, the menu and a
    comment row, none of them chosen. The crop is now baked into the file, so
    every surface (including ones not written yet) shows the framing the person
    picked. See image-cropper.tsx.
  */
  const [pending, setPending] = useState<File | null>(null);

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file
    if (!file) return;
    if (!file.type.startsWith("image/")) return setErr("Please choose an image.");
    /*
      The limit applies to what is CHOSEN, not to what is uploaded. The crop
      re-encodes to a JPEG (PROFILE_EXPORT_EDGE), so the uploaded file is a fraction of this —
      but decoding a 40 MP photo to crop it still costs memory on the phone
      doing it, which is what this guards.
    */
    if (file.size > 15 * 1024 * 1024) return setErr("Image must be under 15 MB.");
    setErr(null);
    setPending(file);
  };

  /** Upload the CROPPED result and hand back its public URL. */
  const upload = async (blob: Blob) => {
    setBusy(true);
    setErr(null);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setErr("Please sign in.");
        return;
      }
      // Always .jpg: the cropper's canvas export is JPEG regardless of what went
      // in, so carrying the original extension would mislabel the bytes.
      const path = `${user.id}/${kind}-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("media").upload(path, blob, {
        upsert: true,
        cacheControl: "3600",
        contentType: "image/jpeg",
      });
      if (error) {
        setErr("Upload failed. Try again.");
        return;
      }
      const { data } = supabase.storage.from("media").getPublicUrl(path);
      onChange(`${data.publicUrl}?v=${Date.now()}`);
      setPending(null);
    } catch {
      setErr("Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const open = () => inputRef.current?.click();

  return (
    <div className={className}>
      <input ref={inputRef} type="file" accept="image/*" onChange={onFile} className="sr-only" aria-hidden tabIndex={-1} />

      {kind === "avatar" ? (
        <button
          type="button"
          onClick={open}
          disabled={busy}
          aria-label="Change profile photo"
          className={
            tone === "paper"
              ? "group relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-[linear-gradient(145deg,#f6e3a4,#b98a2f_38%,#f1d488_62%,#9a6f22)] p-[3px] shadow-[0_6px_16px_-8px_rgba(90,60,10,0.55)]"
              : "group relative h-20 w-20 shrink-0 overflow-hidden rounded-full ring-2 ring-border"
          }
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className={tone === "paper" ? "h-full w-full rounded-full object-cover" : "h-full w-full object-cover"} />
          ) : tone === "paper" ? (
            <span className="flex h-full w-full items-center justify-center rounded-full bg-[#efe7da] text-[#8a6a2c] shadow-[inset_0_2px_6px_rgba(90,60,20,0.18)] dark:bg-[#2b221c] dark:text-[#d9b465]">
              <ImagePlus className="h-6 w-6" />
            </span>
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-600 to-cyan-400 text-white">
              <ImagePlus className="h-6 w-6" />
            </span>
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition group-hover:opacity-100">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={open}
          disabled={busy}
          aria-label="Change cover image"
          className="group relative block h-28 w-full overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-blue-600/30 via-sky-500/15 to-cyan-400/20 sm:h-36"
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="" className="h-full w-full object-cover" />
          ) : null}
          <span
            className={cn(
              "absolute inset-0 flex items-center justify-center gap-2 text-sm font-medium text-white transition",
              value ? "bg-black/30 opacity-0 group-hover:opacity-100" : "bg-black/10",
            )}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-4 w-4" />}
            {busy ? "Uploading…" : "Change cover"}
          </span>
        </button>
      )}

      {err ? <p className="mt-1.5 text-xs text-red-400">{err}</p> : null}

      {/* The framing step. An avatar crops to a circle; everything else crops to
          the shape it will be shown in — `aspect` when the caller knows it,
          otherwise the 16:9 a profile cover renders at. Cropping to the wrong
          one does not solve the framing problem, it just moves it to the page. */}
      {pending ? (
        <ImageCropper
          file={pending}
          aspect={aspect ?? (kind === "avatar" ? 1 : 16 / 9)}
          round={kind === "avatar"}
          output={outputLongEdge ?? PROFILE_EXPORT_EDGE[kind]}
          busy={busy}
          onCancel={() => setPending(null)}
          onDone={(blob) => void upload(blob)}
        />
      ) : null}
    </div>
  );
}
