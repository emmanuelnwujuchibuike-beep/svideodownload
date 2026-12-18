import { describe, expect, it } from "vitest";

import { matchFriends } from "./friends-filter";

const row = (displayName: string, handle: string) => ({ since: "", user: { id: handle, handle, displayName, avatarUrl: null, isVerified: false } });
const rows = [row("Ada Obi", "ada"), row("Chidi K", "chidik"), row("Bola", "bola_x")];

describe("matchFriends", () => {
  it("keeps everyone for an empty query", () => {
    expect(matchFriends(rows, "  ")).toHaveLength(3);
  });
  it("matches name or @handle, case ignored", () => {
    expect(matchFriends(rows, "OBI").map((r) => r.user.handle)).toEqual(["ada"]);
    expect(matchFriends(rows, "@bola").map((r) => r.user.handle)).toEqual(["bola_x"]);
    expect(matchFriends(rows, "zz")).toEqual([]);
  });
});
