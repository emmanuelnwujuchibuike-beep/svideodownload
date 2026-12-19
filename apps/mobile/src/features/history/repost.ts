/** Repost one saved item as a Frenz post, to the audience the member picks (see features/create/handoff.ts). */
import { File, Paths } from "expo-file-system";
import type { useRouter } from "expo-router";
import { Alert } from "react-native";

import { handOff, REPOST_AUDIENCES, repostCaption } from "@/features/create/handoff";
import { kindOf, mimeOf } from "@/features/create/media-rules";
import { choose } from "@/lib/choose";

import type { HistoryRecord } from "./history-state";
import { mediaSourceFor } from "./media-source";

/** Is this file inside the app's own storage (which the uploader can always read)? */
export function inAppStorage(uri: string, roots: readonly string[]): boolean {
  return roots.some((root) => !!root && uri.startsWith(root));
}

/**
 * The Photos copy, as a file inside the app. iOS hands back a path in the Photos library: the player can play it,
 * but the uploader can't always read it (owner 2026-12-19: a repost showed "Failed · Retry" with a blank tile), so it
 * is copied into the cache first. null = it couldn't be copied.
 */
function copyIn(uri: string, r: HistoryRecord): string | null {
  try {
    if (inAppStorage(uri, [Paths.cache.uri, Paths.document.uri])) return uri;
    const ext = (uri.split("?")[0]!.split(".").pop() ?? "mp4").toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    const target = new File(Paths.cache, `frenz-repost-${(r.saveId ?? r.id).replace(/[^a-z0-9-]/gi, "")}.${ext}`);
    if (target.exists) target.delete();
    new File(uri).copy(target);
    return (target.size ?? 0) > 0 ? target.uri : null;
  } catch {
    return null;
  }
}

/** A file the uploader can read: the Photos copy brought into the app, else the server copy (already in the cache). */
async function localFile(r: HistoryRecord): Promise<string> {
  const first = await mediaSourceFor(r).catch(() => null);
  const copied = first?.uri.startsWith("file://") ? copyIn(first.uri, r) : null;
  if (copied) return copied;
  return (await mediaSourceFor(r, true)).uri;
}

function sizeOf(uri: string): number {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

export function repostRecord(r: HistoryRecord, router: ReturnType<typeof useRouter>, after?: { onLeave?(): void }): void {
  choose(
    "Repost to",
    REPOST_AUDIENCES.map((a) => ({
      label: a.label,
      run: () =>
        void (async () => {
          try {
            const uri = await localFile(r);
            const mime = mimeOf({ uri });
            const size = sizeOf(uri);
            // nothing readable: say so here, never a "Failed" tile in the composer
            if (size <= 0) throw new Error("unreadable");
            handOff({
              media: { localId: `r${Date.now()}`, uri, mime, kind: kindOf(mime), sizeBytes: size, width: null, height: null, durationMs: null },
              audience: a.audience,
              caption: repostCaption(r),
            });
            after?.onLeave?.();
            router.push("/create/post");
          } catch {
            Alert.alert("Couldn't open it", "This save isn't on your phone any more. Save it again, then repost.");
          }
        })(),
    })),
  );
}
