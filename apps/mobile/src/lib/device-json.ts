/**
 * A small string map kept on the phone (a JSON file in the app's documents; localStorage on web), for things the app
 * remembers per member without a server round trip: the Trending ranking already viewed, the Pro tour already shown.
 * Best effort both ways: an unreadable file reads as empty, a failed write is ignored.
 */
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

export function deviceMap(file: string, webKey: string) {
  let cache: Record<string, string> | null = null;
  async function load(): Promise<Record<string, string>> {
    if (cache) return cache;
    try {
      const raw = Platform.OS === "web" ? globalThis.localStorage?.getItem(webKey) : new File(Paths.document, file).exists ? await new File(Paths.document, file).text() : null;
      const parsed = raw ? (JSON.parse(raw) as unknown) : {};
      cache = parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
    } catch {
      cache = {};
    }
    return cache;
  }
  return {
    async get(key: string): Promise<string | null> {
      return (await load())[key] ?? null;
    },
    async set(key: string, value: string): Promise<void> {
      const all = { ...(await load()), [key]: value };
      cache = all;
      try {
        const raw = JSON.stringify(all);
        if (Platform.OS === "web") globalThis.localStorage?.setItem(webKey, raw);
        else {
          const f = new File(Paths.document, file);
          if (!f.exists) f.create();
          f.write(raw);
        }
      } catch {
        /* best effort */
      }
    },
  };
}
