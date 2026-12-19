/**
 * A photo for Frenz AI (Image to Video): sent to the website's own upload (POST /api/ai/video/upload, which takes
 * the app's sign-in), stored privately, and answered with a short-lived link the video job starts from.
 */
import { getApi } from "@/lib/api";
import { env } from "@/lib/env";

/** The types the upload takes (Kling: JPEG or PNG). A HEIC photo comes out of the picker as JPEG already. */
export function aiPhotoType(mime: string): "image/jpeg" | "image/png" {
  return mime.toLowerCase() === "image/png" ? "image/png" : "image/jpeg";
}

export async function uploadAiPhoto(uri: string, mime: string): Promise<string> {
  const type = aiPhotoType(mime);
  const body = new FormData();
  // React Native's FormData takes a file as { uri, name, type }
  body.append("file", { uri, name: type === "image/png" ? "photo.png" : "photo.jpg", type } as unknown as Blob);
  const token = await getApi().bearerToken();
  const res = await fetch(`${env.apiBaseUrl}/api/ai/video/upload`, { method: "POST", body, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const json = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
  if (!res.ok || !json?.url) throw new Error(json?.error || (res.status === 413 ? "That photo is too large." : "The photo didn't upload. Try again."));
  return json.url;
}
