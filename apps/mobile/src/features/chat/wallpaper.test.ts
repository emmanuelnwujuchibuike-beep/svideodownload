import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const chat = read("app/chat/[id].tsx");
const picker = read("features/chat/WallpaperPicker.tsx");
const sdk = readFileSync(resolve(__dirname, "../../../../../lib/sdk/client.ts"), "utf8");

describe("chat wallpapers (owner: \"chat wallpapers\")", () => {
  it("the room paints your own wallpaper over the shared one, behind the messages", () => {
    expect(chat).toMatch(/source=\{\{ uri: \(myWallpaper \?\? sharedWallpaper\)! \}\}/);
    // teeth: the shared one winning would read sharedWallpaper ?? myWallpaper
    expect(chat).not.toContain("sharedWallpaper ?? myWallpaper");
  });
  it("Both of you saves on the chat; Only you saves on your own look — both uploaded to Frenz first", () => {
    expect(picker).toMatch(/scope === "both"\) await getApi\(\)\.saveChatSettings\(conversationId, \{ wallpaperUrl: url \}\)/);
    expect(picker).toMatch(/await getApi\(\)\.saveChatAppearance\(conversationId, \{ wallpaperUrl: url \}\)/);
    expect(picker).toMatch(/const url = await uploadFile\(/);
  });
  it("the SDK reaches the website's routes", () => {
    expect(sdk).toMatch(/chatAppearance\([\s\S]*?`\/api\/chat-appearance-preferences`/);
    expect(sdk).toMatch(/wallpaperUrl\?: string \| null;[^)]*\}\): Promise<\{ ok: true \}>/);
  });
});
