import { describe, expect, it } from "vitest";

import { COMMENT_MOODS as SERVER } from "@/lib/social/comment-meta";

import { COMMENT_MOODS } from "./types";

describe("COMMENT_MOODS", () => {
  it("the app's list is the server's, in order (a mood the server doesn't know is dropped on save)", () => {
    expect(COMMENT_MOODS.map((m) => [m.id, m.label, m.emoji])).toEqual(SERVER.map((m) => [m.id, m.label, m.emoji]));
  });
});
