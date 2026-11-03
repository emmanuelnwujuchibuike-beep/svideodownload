import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The hourly run (streak reminders + held summaries) now also carries the 48-hour chat reminder (Phase 2,
  2026-11-03). Pinned: the existing tasks run and report exactly as before whatever the new step does — throw,
  hang, or nothing — and the new step runs after them.
*/

const calls: string[] = [];
const chat = vi.hoisted(() => ({ mode: "ok" as "ok" | "throw" | "hang" }));

vi.mock("@/lib/cron/auth", () => ({ cronAuthorized: async () => true }));
vi.mock("@/lib/streaks/reminders", () => ({ runStreakReminders: async () => (calls.push("streaks"), { candidates: 3, sent: 2 }) }));
vi.mock("@/lib/notifications/held-summary", () => ({ runHeldSummaries: async () => (calls.push("held"), { sent: 1 }) }));
vi.mock("@/lib/notifications/chat-reminders", () => ({
  runChatReminders: async () => {
    calls.push("chat");
    if (chat.mode === "throw") throw new Error("database unreachable");
    if (chat.mode === "hang") return new Promise(() => {});
    return { active: false };
  },
}));

const { POST } = await import("./route");
const call = async () => (await POST(new Request("http://x/api/cron/streak-reminders", { method: "POST" }))).json();

describe("the hourly run with the chat reminder added", () => {
  beforeEach(() => {
    calls.length = 0;
    chat.mode = "ok";
  });

  it("runs streaks, then held summaries, then the chat reminder — and reports all three", async () => {
    expect(await call()).toEqual({ candidates: 3, sent: 2, heldSummaries: { sent: 1 }, chatReminders: { active: false } });
    expect(calls).toEqual(["streaks", "held", "chat"]);
  });

  it("🔴 a chat reminder that throws changes nothing about the existing tasks", async () => {
    chat.mode = "throw";
    expect(await call()).toEqual({ candidates: 3, sent: 2, heldSummaries: { sent: 1 }, chatReminders: { error: "chat reminder run failed" } });
  });

  it("🔴 a chat reminder that never finishes is cut off; the existing results still return", async () => {
    vi.useFakeTimers();
    chat.mode = "hang";
    const pending = call();
    await vi.advanceTimersByTimeAsync(36_000);
    expect(await pending).toEqual({ candidates: 3, sent: 2, heldSummaries: { sent: 1 }, chatReminders: { error: "chat reminder run timed out" } });
    vi.useRealTimers();
  });
});
