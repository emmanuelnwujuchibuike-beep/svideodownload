import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import * as site from "../../../../../lib/social/message-media";
import { ALLOWED, attachProblem, clock, kindForMime, MAX_ATTACHMENTS, MAX_BYTES, mimeFor, waveformFrom } from "./attach-rules";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("what a chat can send matches the website", () => {
  it("same file types, sizes and count as lib/social/message-media.ts", () => {
    expect(ALLOWED).toEqual(site.ALLOWED_MIME);
    expect(MAX_BYTES).toEqual(site.MAX_SIZE_BYTES);
    expect(MAX_ATTACHMENTS).toBe(site.MAX_ATTACHMENTS_PER_MESSAGE);
  });
  it("the check has teeth: an app list with one type more is not the website's", () => {
    expect({ ...ALLOWED, document: [...ALLOWED.document, "application/vnd.android.package-archive"] }).not.toEqual(site.ALLOWED_MIME);
  });
  it("refuses APKs and oversize files, in plain words", () => {
    expect(attachProblem("application/vnd.android.package-archive", 10)).toMatch(/can't send this type/);
    expect(attachProblem("image/jpeg", 26 * 1024 * 1024)).toMatch(/up to 25\.0 MB/);
    expect(attachProblem("application/pdf", 1000)).toBeNull();
  });
  it("names a file's type from its name when the picker says nothing useful", () => {
    expect(mimeFor("Report.PDF", "application/octet-stream")).toBe("application/pdf");
    expect(mimeFor("notes.docx", null)).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(mimeFor("song.mp3", "audio/mpeg")).toBe("audio/mpeg");
    expect(kindForMime(mimeFor("clip.mov", ""))).toBe("video");
  });
});

describe("voice notes", () => {
  it("bars are 6–100 (the website's scale), the loudest moment of each slice", () => {
    const bars = waveformFrom([-60, -60, 0, -30, -45, -60], 3);
    expect(bars).toEqual([6, 100, 25]);
    expect(waveformFrom([], 5)).toEqual([30, 30, 30, 30, 30]);
    expect(waveformFrom(Array.from({ length: 500 }, () => -20)).length).toBe(46);
  });
  it("shows its length as m:ss", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(65_400)).toBe("1:05");
  });
});

describe("the chat sends files, voice notes, places and friends", () => {
  const chat = read("app/chat/[id].tsx");
  const thread = read("features/chat/use-chat.ts");
  it("uploads every file before the message goes, and names them in it", () => {
    expect(thread).toMatch(/await uploadAttachment\(f,/);
    expect(thread).toMatch(/attachments \? \{ attachments \}/);
    expect(thread).toMatch(/metadata: p\.meta/);
  });
  it("the + opens the attach grid; an empty box shows the microphone", () => {
    expect(chat).toContain('<AttachSheet visible={sheet === "attach"}');
    expect(chat).toMatch(/accessibilityLabel="Record a voice note"/);
    expect(chat).toContain("<VoiceRecorder");
  });
  it("asks before sharing where you are", () => {
    expect(chat).toMatch(/Share your location\?[\s\S]*currentPlace\(\)/);
  });
  it("uses the website's wording for the box and the empty chat", () => {
    expect(chat).toMatch(/"Edit your message…" : replyTo \? "Write a reply…" : "Send a chat"/);
    expect(chat).toContain("Send the first message to start the conversation.");
  });
});
