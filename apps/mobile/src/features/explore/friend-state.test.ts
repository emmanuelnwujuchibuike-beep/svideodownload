import { describe, expect, it } from "vitest";

import { buttonFor, statesFrom } from "./friend-state";

const u = (id: string) => ({
  id,
  handle: id,
  displayName: id,
  avatarUrl: null,
  isVerified: false,
});

describe("statesFrom", () => {
  it("marks friends, requests both ways, and yourself", () => {
    const s = statesFrom(
      {
        friends: [{ since: "", user: u("a") }],
        outgoing: [{ id: "r1", note: null, createdAt: "", user: u("b") }],
        incoming: [{ id: "r2", note: null, createdAt: "", user: u("c") }],
      },
      "me",
    );
    expect(s).toEqual({
      a: "friends",
      b: "outgoing",
      c: "incoming",
      me: "self",
    });
  });
});

describe("buttonFor", () => {
  it("offers Add friend to a stranger, Requested (cancel) after sending, Accept for an incoming request", () => {
    expect(buttonFor("none")).toMatchObject({
      label: "Add friend",
      action: "request",
    });
    expect(buttonFor("outgoing")).toMatchObject({
      label: "Requested",
      action: "cancel",
    });
    expect(buttonFor("incoming")).toMatchObject({
      label: "Accept",
      action: "accept",
    });
  });
  it("never offers an action on a friend or on yourself", () => {
    expect(buttonFor("friends").action).toBeNull();
    expect(buttonFor("self").action).toBeNull();
  });
});
