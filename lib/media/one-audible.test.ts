import { afterEach, describe, expect, it } from "vitest";

import { installOneAudible } from "./one-audible";

/*
  A tiny fake page (no DOM library in this repo): media elements are instances of a stub HTMLMediaElement, the document
  records its capture listeners and answers querySelectorAll with the elements. Enough to prove the rule itself.
*/
class FakeMedia {
  muted = false;
  paused = true;
  volume = 1;
  constructor(readonly name: string) {}
}

function page(media: FakeMedia[]) {
  const listeners: Record<string, ((e: { target: unknown }) => void)[]> = {};
  const g = globalThis as Record<string, unknown>;
  g.HTMLMediaElement = FakeMedia;
  g.window = {};
  g.document = {
    addEventListener: (type: string, fn: (e: { target: unknown }) => void, capture: boolean) => {
      expect(capture).toBe(true); // media events do not bubble — only the capture phase sees them
      (listeners[type] ??= []).push(fn);
    },
    querySelectorAll: () => media,
  };
  return (type: string, target: FakeMedia) => (listeners[type] ?? []).forEach((fn) => fn({ target }));
}

afterEach(() => {
  const g = globalThis as Record<string, unknown>;
  delete g.HTMLMediaElement;
  delete g.window;
  delete g.document;
});

describe("one sound at a time, page-wide", () => {
  it("the download reward ad starting with sound mutes the result card's ad and the hero — the newest wins", () => {
    const card = Object.assign(new FakeMedia("result card ad"), { paused: false, muted: false });
    const hero = Object.assign(new FakeMedia("hero"), { paused: false, muted: false });
    const reward = new FakeMedia("reward ad");
    const fire = page([card, hero, reward]);
    installOneAudible();

    Object.assign(reward, { paused: false, muted: false });
    fire("playing", reward);

    expect(reward.muted).toBe(false);
    expect(card.muted).toBe(true);
    expect(hero.muted).toBe(true);
  });

  it("a MUTED video starting does not silence anything, and a paused one is left alone", () => {
    const audible = Object.assign(new FakeMedia("audible"), { paused: false, muted: false });
    const pausedOne = Object.assign(new FakeMedia("paused"), { paused: true, muted: false });
    const quiet = Object.assign(new FakeMedia("quiet"), { paused: false, muted: true });
    const fire = page([audible, pausedOne, quiet]);
    installOneAudible();

    fire("playing", quiet);
    expect(audible.muted).toBe(false);

    // unmuting the card ad by its own speaker takes the sound back
    Object.assign(quiet, { muted: false });
    fire("volumechange", quiet);
    expect(audible.muted).toBe(true);
    expect(pausedOne.muted).toBe(false);
  });

  it("teeth: installed twice, it still listens once", () => {
    const a = Object.assign(new FakeMedia("a"), { paused: false, muted: false });
    const b = new FakeMedia("b");
    let calls = 0;
    const fire = page([a, b]);
    const doc = (globalThis as { document: { addEventListener: (...x: unknown[]) => void } }).document;
    const add = doc.addEventListener;
    doc.addEventListener = (...x: unknown[]) => {
      calls++;
      add(...x);
    };
    installOneAudible();
    installOneAudible();
    expect(calls).toBe(2); // "playing" + "volumechange", once
    Object.assign(b, { paused: false, muted: false });
    fire("playing", b);
    expect(a.muted).toBe(true);
  });
});
