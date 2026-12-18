/** One History item's options, shared by the list and the viewer. */
import * as Clipboard from "expo-clipboard";
import type { useRouter } from "expo-router";
import { Alert } from "react-native";

import type { HistoryRecord } from "./history-state";
import { history } from "./store";

export function openHistoryMenu(r: HistoryRecord, router: ReturnType<typeof useRouter>, after?: { onLeave?(): void }): void {
  Alert.alert(r.title || "Untitled", r.platformName, [
    { text: r.favorite ? "Remove from Favourites" : "Add to Favourites", onPress: () => history.setFavorite(r.id, !r.favorite) },
    {
      text: "Save again",
      onPress: () => {
        after?.onLeave?.();
        router.push({ pathname: "/scan-rewatch", params: { link: r.url } });
      },
    },
    { text: "Copy link", onPress: () => void Clipboard.setStringAsync(r.url) },
    r.private ? { text: "Return from Private", onPress: () => history.setPrivate([r.id], false) } : { text: "Move to Private", onPress: () => history.setPrivate([r.id], true) },
    {
      text: "Remove from History",
      style: "destructive",
      onPress: () => {
        history.remove([r.id]);
        after?.onLeave?.();
      },
    },
    { text: "Cancel", style: "cancel" },
  ]);
}
