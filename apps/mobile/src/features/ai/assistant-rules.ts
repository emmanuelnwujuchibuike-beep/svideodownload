/** The Frenz AI chat (app/ai-chat.tsx): what it starts with, what it sends, and how a reply is reported. */
import { SUPPORT_EMAIL, type AssistantTurn } from "@frenzsave/sdk";

/** Questions a member can tap to start — about Frenz itself, which the assistant knows. */
export const STARTERS = ["How do I save a video from a link?", "What can I make with Frenz AI?", "How do I make my account private?", "How do Exclusive posts work?"] as const;

export const MESSAGE_MAX = 2000;
/** The route keeps the last 12 turns (app/api/assistant/route.ts); sending more is waste. */
export const TURNS_SENT = 12;

export function turnsToSend(turns: AssistantTurn[]): AssistantTurn[] {
  const recent = turns.slice(-TURNS_SENT);
  // a conversation sent to the model starts with the member
  const first = recent.findIndex((t) => t.role === "user");
  return first < 0 ? [] : recent.slice(first);
}

/** A report of an AI reply goes to Frenz support by email, with the reply quoted so the team can see it. */
export function reportReplyUrl(reply: string): string {
  const body = `I'm reporting this Frenz AI reply:\n\n"${reply.slice(0, 1500)}"\n\nWhat's wrong with it:\n`;
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Report a Frenz AI reply")}&body=${encodeURIComponent(body)}`;
}
