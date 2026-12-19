/**
 * Black covers (owner 2026-12-19: "following shouldn't be black, they should have a cover thumbnail").
 *
 * Covers the app made before 2026-12-19 were taken at the very first frame, which in many phone videos is black. The
 * repair job (server/services/cover-repair-service.ts, on the worker, which has ffmpeg and the storage keys) reads each
 * video post's cover, measures its brightness, and when it is black cuts a frame further in, checks THAT isn't black
 * either, stores it and points the post at it. These are its pure rules, so they can be tested.
 *
 * 🔴 No user input reaches ffmpeg: it only ever reads our own media addresses (`ownKey` must find the object in our
 * bucket), and every argument is built here from constants.
 */

/** Average brightness (0–255) below which a picture counts as black. A night scene is ~30–60; a black frame is <10. */
export const DARK_LUMA = 16;

/** Where to look for a real frame, in order: 1 s in, then further, then just after the start. */
export const FRAME_TIMES = [1, 2.5, 4, 0.5] as const;

/** How many posts one run looks at: a run stays well inside its time limit. */
export const REPAIR_BATCH = 12;

/** The settings row that remembers how far the job has got (oldest first, then each new post as it comes). */
export const CURSOR_KEY = "cover_repair_cursor";

export function isBlack(luma: number | null): boolean {
  return luma !== null && luma < DARK_LUMA;
}

/** ffmpeg: the picture squeezed to one grey pixel, written as one raw byte — its average brightness. */
export function lumaArgs(input: string): string[] {
  return ["-v", "error", "-nostdin", "-i", input, "-frames:v", "1", "-vf", "scale=1:1:flags=area,format=gray", "-f", "rawvideo", "-"];
}

/** ffmpeg: one JPEG frame `seconds` into the video, at most 720 wide, to stdout. */
export function frameArgs(input: string, seconds: number): string[] {
  return ["-v", "error", "-nostdin", "-ss", String(seconds), "-i", input, "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "4", "-f", "image2", "-vcodec", "mjpeg", "-"];
}

/** Where the new cover goes: beside the member's other pictures, never over the old file. */
export function coverKey(mediaKey: string, postId: string, now: number): string {
  const owner = mediaKey.split("/").find((s) => s && s !== "post-media") ?? "covers";
  return `${owner}/images/${now}-cover-${postId.slice(0, 8)}.jpg`;
}
