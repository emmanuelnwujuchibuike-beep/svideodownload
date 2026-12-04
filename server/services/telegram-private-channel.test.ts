import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { markedChannelId, parseTelegramUrl, resolveEntity } from "./telegram-mtproto";

/**
 * Owner 2026-12-03: t.me/c/3531007290/140 answered "Couldn't fetch this Telegram media". The bare id was handed to
 * getEntity as a STRING, which GramJS reads as a username — so no private channel ever resolved.
 */
class PeerChannel {
  channelId: unknown;
  constructor(o: { channelId: unknown }) {
    this.channelId = o.channelId;
  }
}
const Api = { PeerChannel };

describe("private channel links (t.me/c/<id>/<msg>)", () => {
  it("parse to the channel id and message", () => {
    expect(parseTelegramUrl("https://t.me/c/3531007290/140")).toEqual({ channelId: "3531007290", messageId: 140 });
    expect(markedChannelId("3531007290")).toBe("-1003531007290");
  });

  it("resolve as a CHANNEL peer — after reading the dialogs when the session has not cached it yet", async () => {
    const seen: unknown[] = [];
    let dialogs = 0;
    const client = {
      getDialogs: async () => {
        dialogs++;
      },
      getEntity: async (p: unknown) => {
        seen.push(p);
        if (dialogs === 0) throw new Error("Could not find the input entity");
        return { id: "channel" };
      },
    };
    await expect(resolveEntity(client, Api, { channelId: "3531007290", messageId: 140 })).resolves.toEqual({ id: "channel" });
    expect(dialogs).toBe(1);
    expect(seen[0]).toBeInstanceOf(PeerChannel);
    expect(String((seen[0] as PeerChannel).channelId)).toBe("3531007290");
    // teeth: never the bare digit string, which GramJS treats as a username
    expect(seen).not.toContain("3531007290");
  });
});
