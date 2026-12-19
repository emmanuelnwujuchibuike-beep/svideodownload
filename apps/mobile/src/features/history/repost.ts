/** Repost one saved item as a Frenz post, to the audience the member picks (see features/create/handoff.ts). */
import { File } from "expo-file-system";
import type { useRouter } from "expo-router";
import { Alert } from "react-native";

import { handOff, REPOST_AUDIENCES, repostCaption } from "@/features/create/handoff";
import { kindOf, mimeOf } from "@/features/create/media-rules";
import { choose } from "@/lib/choose";

import type { HistoryRecord } from "./history-state";
import { mediaSourceFor } from "./media-source";

/** A file the uploader can read from disk: the Photos copy when it is a plain file, else the cached server copy. */
async function localFile(r: HistoryRecord): Promise<string> {
  const first = await mediaSourceFor(r).catch(() => null);
  if (first?.uri.startsWith("file://")) return first.uri;
  return (await mediaSourceFor(r, true)).uri;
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
            let size = 0;
            try {
              size = new File(uri).size ?? 0;
            } catch {
              size = 0;
            }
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
