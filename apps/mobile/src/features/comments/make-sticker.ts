/**
 * Making a video sticker on the phone (the website's video-sticker-maker): a clip of at most 3 seconds from the camera
 * or your videos, trimmed in the system editor and exported small (iPhone: 640 px), its first frame as the poster.
 * Both go to your own upload folders, then POST /api/stickers/video records the sticker and puts it in your library.
 *
 * Android's system picker can't shrink a video; a clip bigger than 640 px is refused with a clear message (the server
 * would refuse it too). Recording with the camera keeps it short.
 */
import type { VideoStickerClip } from "@frenzsave/sdk";
import * as ImagePicker from "expo-image-picker";

import { uploadFile, uploadVideoCover } from "@/features/create/upload";
import { getApi } from "@/lib/api";

import { VIDEO_STICKER_MAX_MS, videoStickerProblem } from "./comment-stickers";

export async function makeVideoSticker(source: "camera" | "library"): Promise<VideoStickerClip | null> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["videos"],
    allowsEditing: true,
    videoMaxDuration: Math.floor(VIDEO_STICKER_MAX_MS / 1000),
    videoExportPreset: ImagePicker.VideoExportPreset.H264_640x480,
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.VGA640x480,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("Allow camera access for Frenz in Settings to record a sticker.");
  }
  const res = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  const durationMs = a.duration != null ? Math.round(a.duration) : null;
  const problem = videoStickerProblem({ durationMs, width: a.width || null, height: a.height || null });
  if (problem) throw new Error(problem);
  const mime = a.mimeType ?? "video/mp4";
  const ext = /webm/i.test(mime) ? "webm" : /quicktime|mov/i.test(mime) || /\.mov$/i.test(a.uri) ? "mov" : "mp4";
  const [videoUrl, posterUrl] = await Promise.all([uploadFile(a.uri, mime, "video", undefined, a.fileSize ?? 0, ext), uploadVideoCover(a.uri)]);
  if (!posterUrl) throw new Error("Couldn't make the sticker's picture. Try another clip.");
  const out = await getApi().createVideoSticker({
    videoUrl,
    posterUrl,
    durationMs: durationMs!,
    width: Math.round(a.width),
    height: Math.round(a.height),
    // an H.264 QuickTime file plays as MP4 everywhere the sticker shows
    mime: ext === "webm" ? "video/webm" : "video/mp4",
  });
  return out.sticker;
}
