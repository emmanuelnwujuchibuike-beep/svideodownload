/**
 * Change the profile photo or cover, the way the website does (components/social/image-upload.tsx): the picture
 * goes to Supabase Storage, bucket `media`, in the member's own folder (`<userId>/avatar-<time>.jpg`, Storage RLS
 * allows only that folder), and its public address is saved with PATCH /api/profile. Nothing else is uploaded.
 *
 * The phone's own picker does the cropping: square for the photo; the cover keeps the picture's shape on iPhone
 * (its picker only crops squares) and is shown cropped to the cover, as the website shows it.
 */
import * as ImagePicker from "expo-image-picker";
import { Platform } from "react-native";

import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { getSupabase } from "@/lib/supabase";

export type PhotoKind = "avatar" | "banner";
export type PhotoSource = "library" | "camera";

/** The storage path the website uses for this member and kind. Pure, for tests. */
export function photoPath(userId: string, kind: PhotoKind, now: number): string {
  return `${userId}/${kind}-${now}.jpg`;
}

/** The saved address, with the website's cache-buster so a new picture shows at once. Pure, for tests. */
export function cacheBusted(publicUrl: string, now: number): string {
  return `${publicUrl}${publicUrl.includes("?") ? "&" : "?"}v=${now}`;
}

async function pick(kind: PhotoKind, source: PhotoSource): Promise<ImagePicker.ImagePickerAsset | null> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.85,
    allowsEditing: kind === "avatar" || Platform.OS === "android",
    aspect: kind === "avatar" ? [1, 1] : [16, 9],
  };
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("camera-denied");
    const res = await ImagePicker.launchCameraAsync(options);
    return res.canceled ? null : (res.assets[0] ?? null);
  }
  const res = await ImagePicker.launchImageLibraryAsync(options);
  return res.canceled ? null : (res.assets[0] ?? null);
}

/**
 * Pick, upload and save a new photo or cover. Resolves to the new address, or null when the person cancelled.
 * Throws with a plain sentence for the screen to show.
 */
export async function changeProfilePhoto(kind: PhotoKind, source: PhotoSource): Promise<string | null> {
  let asset: ImagePicker.ImagePickerAsset | null;
  try {
    asset = await pick(kind, source);
  } catch (e) {
    throw new Error(e instanceof Error && e.message === "camera-denied" ? "Allow camera access for Frenz in Settings to take a photo." : "Your photos couldn't be opened. Try again.");
  }
  if (!asset) return null;

  const sb = getSupabase();
  const userId = (await sb?.auth.getSession())?.data.session?.user.id;
  if (!sb || !userId) throw new Error("Sign in again to change your picture.");

  const now = Date.now();
  const path = photoPath(userId, kind, now);
  const bytes = await (await fetch(asset.uri)).arrayBuffer();
  const { error } = await sb.storage.from("media").upload(path, bytes, { upsert: true, cacheControl: "3600", contentType: "image/jpeg" });
  if (error) throw new Error("The upload didn't finish. Check your connection and try again.");
  const url = cacheBusted(sb.storage.from("media").getPublicUrl(path).data.publicUrl, now);

  try {
    await getApi().updateProfile(kind === "avatar" ? { avatar_url: url } : { banner_url: url });
  } catch {
    throw new Error("Your picture uploaded but couldn't be saved. Try again.");
  }
  return url;
}

/** Remove the cover or photo (the profile falls back to the glow, or the initial). */
export async function removeProfilePhoto(kind: PhotoKind): Promise<void> {
  await getApi().updateProfile(kind === "avatar" ? { avatar_url: null } : { banner_url: null });
}

/**
 * The website's picture menu: choose from the library, take one, or remove the current one. `onBusy` brackets
 * the work; `onDone` gets the new address (null after a removal); `onError` gets a sentence to show.
 */
export function openPhotoMenu(
  kind: PhotoKind,
  hasPicture: boolean,
  cb: { onBusy(busy: boolean): void; onDone(url: string | null): void; onError(message: string): void },
): void {
  const work = (job: () => Promise<string | null | undefined>, fallback: string) => {
    cb.onBusy(true);
    job()
      .then((url) => {
        if (url !== undefined) cb.onDone(url);
      })
      .catch((e: unknown) => cb.onError(e instanceof Error && e.message ? e.message : fallback))
      .finally(() => cb.onBusy(false));
  };
  const change = (source: PhotoSource) =>
    work(async () => (await changeProfilePhoto(kind, source)) ?? undefined, "Your picture didn't change. Try again.");
  choose(kind === "avatar" ? "Profile photo" : "Cover", [
    { label: "Choose from library", run: () => change("library") },
    { label: kind === "avatar" ? "Take photo" : "Take a picture", run: () => change("camera") },
    ...(hasPicture
      ? [
          {
            label: kind === "avatar" ? "Remove photo" : "Remove cover",
            destructive: true,
            run: () => work(async () => (await removeProfilePhoto(kind), null), "That didn't save. Try again."),
          },
        ]
      : []),
  ]);
}
