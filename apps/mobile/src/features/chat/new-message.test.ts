import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** owner 2026-12-19: the pencil opens a white card (not the iOS action sheet / Liquid Glass) and a full-screen picker with Friends, People and Groups. */
describe("starting a new message", () => {
  const inbox = read("app/(tabs)/messages.tsx");
  const ui = read("features/chat/NewMessage.tsx");
  const compose = inbox.slice(inbox.indexOf("const compose ="), inbox.indexOf("\n", inbox.indexOf("const compose =")));

  it("the pencil opens our white menu, never the native action sheet", () => {
    expect(compose).toContain('setSheet("compose")');
    expect(compose).not.toMatch(/choose\(|ActionSheetIOS/);
    expect(inbox).toMatch(/<NewMessageMenu[\s\S]*visible=\{sheet === "compose"\}/);
    expect(ui).not.toMatch(/ActionSheetIOS|GlassSurface|GlassView|expo-glass-effect/);
    // the card is the opaque white surface
    expect(ui).toMatch(/backgroundColor: theme\.colors\.surface, borderRadius: 24/);
  });

  it("the picker is full screen, not a sheet", () => {
    expect(ui).toMatch(/presentationStyle="fullScreen"/);
    expect(inbox).not.toContain("PeoplePickerSheet");
  });

  it("has Friends, People and Groups tabs; People leaves out friends and you", () => {
    for (const t of ['label: "Friends"', 'label: "People"', 'label: "Groups"']) expect(ui).toContain(t);
    expect(ui).toMatch(/filter\(\(p\) => p\.id !== myId && !friendIds\.has\(p\.id\)\)/);
    expect(ui).toMatch(/search\(term, undefined, "people"\)/);
  });
});
