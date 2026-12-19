import { describe, expect, it, vi } from "vitest";

import { BULK_MAX, bulkPlan, canRun, outcomeLine, sendToEach, togglePick } from "./bulk";

const dm = (id: string, other: string) => ({ id, type: "direct" as const, other: { id: other } as never });
const group = (id: string) => ({ id, type: "group" as const, other: null });
const secret = (id: string, other: string) => ({ id, type: "secret" as const, other: { id: other } as never });

describe("picking several chats", () => {
  it("a message goes to every picked chat but Secret Chats", () => {
    const plan = bulkPlan([dm("c1", "u1"), group("g1"), secret("s1", "u2")]);
    expect(plan.sendTo.map((c) => c.id)).toEqual(["c1", "g1"]);
    expect(plan.skippedSecret).toBe(1);
  });
  it("a group takes the people from one-to-one chats, once each", () => {
    const plan = bulkPlan([dm("c1", "u1"), dm("c2", "u1"), secret("s1", "u2"), group("g1")]);
    expect(plan.people).toEqual(["u1", "u2"]);
    expect(plan.skippedGroups).toBe(1);
  });
  it("never picks more than BULK_MAX", () => {
    let ids: string[] = [];
    for (let i = 0; i < BULK_MAX + 5; i++) ids = togglePick(ids, `c${i}`);
    expect(ids).toHaveLength(BULK_MAX);
    expect(togglePick(ids, "c0")).toHaveLength(BULK_MAX - 1);
  });
  it("each mode needs what it needs", () => {
    const plan = bulkPlan([dm("c1", "u1")]);
    expect(canRun("message", plan, "hi", "")).toBe(true);
    expect(canRun("message", plan, "   ", "")).toBe(false);
    expect(canRun("group", plan, "", "Team")).toBe(true);
    expect(canRun("group", plan, "", " ")).toBe(false);
    expect(canRun("announcement", plan, "", "News")).toBe(false);
    expect(canRun("announcement", plan, "Meeting at 5", "News")).toBe(true);
    expect(canRun("group", bulkPlan([group("g1")]), "", "Team")).toBe(false);
  });
});

describe("sending to each", () => {
  it("sends one by one, keeps going past a failure, and reports it", async () => {
    const send = vi.fn(async (id: string, _body: string, _clientId: string) => {
      if (id === "c2") throw new Error("offline");
    });
    const out = await sendToEach(["c1", "c2", "c3"], "hello", (id) => `k-${id}`, send);
    expect(out).toEqual({ sent: 2, failed: ["c2"] });
    expect(send.mock.calls.map((c) => c[2])).toEqual(["k-c1", "k-c2", "k-c3"]);
    expect(outcomeLine(out, 1)).toBe("Sent to 2 chats · 1 didn't send — tap Send to try those again · 1 secret chat was left out");
  });
});
