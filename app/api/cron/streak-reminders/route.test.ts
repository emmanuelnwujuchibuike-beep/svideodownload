import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The hourly run (streak reminders + held summaries) now also carries the 48-hour chat reminder (Phase 2,
  2026-11-03) and the admin-activated campaigns (Phase 4). Pinned: the existing tasks run and report exactly as
  before whatever the new steps do — throw, hang, or nothing — the new steps run after them, and neither new step
  can change the other's result.
*/

const calls: string[] = [];
const chat = vi.hoisted(() => ({ mode: "ok" as "ok" | "throw" | "hang" }));
const camp = vi.hoisted(() => ({ mode: "ok" as "ok" | "throw" | "hang" }));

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
vi.mock("@/lib/notifications/campaigns/runner", () => ({
  runCampaigns: async () => {
    calls.push("campaigns");
    if (camp.mode === "throw") throw new Error("database unreachable");
    if (camp.mode === "hang") return new Promise(() => {});
    return { active: 0 };
  },
}));

const { POST } = await import("./route");
const call = async () => (await POST(new Request("http://x/api/cron/streak-reminders", { method: "POST" }))).json();
const base = { candidates: 3, sent: 2, heldSummaries: { sent: 1 } };

describe("the hourly run with the chat reminder and the campaigns added", () => {
  beforeEach(() => {
    calls.length = 0;
    chat.mode = "ok";
    camp.mode = "ok";
  });

  it("runs streaks, then held summaries, then the chat reminder and the campaigns — and reports all of them", async () => {
    expect(await call()).toEqual({ ...base, chatReminders: { active: false }, campaigns: { active: 0 } });
    expect(calls.slice(0, 2)).toEqual(["streaks", "held"]);
    expect(calls.slice(2).sort()).toEqual(["campaigns", "chat"]);
  });

  it("🔴 a chat reminder that throws changes nothing about the existing tasks or the campaigns", async () => {
    chat.mode = "throw";
    expect(await call()).toEqual({ ...base, chatReminders: { error: "chat reminder run failed" }, campaigns: { active: 0 } });
  });

  it("🔴 a campaign run that throws changes nothing about the existing tasks or the chat reminder", async () => {
    camp.mode = "throw";
    expect(await call()).toEqual({ ...base, chatReminders: { active: false }, campaigns: { error: "campaign run failed" } });
  });

  it("🔴 a step that never finishes is cut off; everything else still returns", async () => {
    vi.useFakeTimers();
    chat.mode = "hang";
    camp.mode = "hang";
    const pending = call();
    await vi.advanceTimersByTimeAsync(36_000);
    expect(await pending).toEqual({ ...base, chatReminders: { error: "chat reminder run timed out" }, campaigns: { error: "campaign run timed out" } });
    vi.useRealTimers();
  });
});
