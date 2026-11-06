import type { RowSpec } from "@/features/account/channel-switch-card";
import type { EngagementPrefs } from "@/lib/notifications/campaigns/prefs";

/**
 * What the two Phase 3 cards on /account/notifications show (2026-11-03) — pure, so the wording and every
 * switch's starting position are tested without a browser (engagement-settings-model.test.ts).
 *
 * Only choices that EXIST are offered. Pushes for new messages, mentions, comments, replies and follows share
 * the editor's existing "Social" switch and have no email; splitting them would be a second preferences system,
 * so the cards say where they live instead of inventing switches. The global switches are never overridden: a
 * card that a global switch silences says so, in words, and what is chosen here applies once it is back on.
 *
 * The marketing wording follows owner decision D1 exactly: product-update emails are ON for a member who never
 * answered, until they turn them off — never described as something they opted in to.
 */

export interface EngagementInputs {
  masterEnabled: boolean;
  pushEnabled: boolean;
  optionalEmail: boolean;
  messageEmail: { on: boolean; hasPush: boolean; ready: boolean };
  engagement: { prefs: EngagementPrefs; ready: boolean };
  marketing: { answer: boolean | null; effective: boolean; ready: boolean };
}

export interface CardModel {
  rows: RowSpec[];
  notes: string[];
}

function globalNotes(i: EngagementInputs, hasPush: boolean, hasEmail: boolean): string[] {
  const out: string[] = [];
  if (!i.masterEnabled) out.push("All notifications are switched off above, so nothing here is sent until you turn them back on.");
  else if (hasPush && !i.pushEnabled) out.push("Push notifications are off above, so the push switches here have no effect until you turn them back on.");
  if (hasEmail && !i.optionalEmail) out.push("Optional emails are off, so the email switches here have no effect until you turn them back on.");
  return out;
}

/**
 * Owner, 2026-11-06: an activity category offers its EMAIL switch only, off until the member turns it on. Its push is
 * always on, so there is no push switch to show: the hint says how pushes are stopped instead.
 */
const both = (category: string, prefs: { push: boolean; email: boolean }) => [
  { id: `${category}-email`, label: "Email", on: prefs.email, target: { engagement: { category, channel: "email" as const } } },
];
export const PUSH_STAYS_ON = "Push notifications for these stay on. To stop them, turn notifications off above or in your phone's settings.";

/** "Messages": the new-message email (0262, existing switch) and the 48-hour unread reminder (0322). */
export function messageAlertsCard(i: EngagementInputs): CardModel {
  const rows: RowSpec[] = [];
  if (i.messageEmail.ready) {
    rows.push({
      id: "chat-messages",
      title: "New messages",
      desc: "An email when a chat has messages you haven't read — at most one an hour per chat, and never while you're in it.",
      switches: [{ id: "chat-messages-email", label: "Email", on: i.messageEmail.on, target: { field: "messageEmail" } }],
      ...(i.messageEmail.hasPush ? {} : { hint: "To turn this off, first turn on push on one of your devices — so new messages can still reach you." }),
    });
  }
  if (i.engagement.ready) {
    rows.push({
      id: "chat-reminders",
      title: "Unread message reminders",
      desc: "One reminder when a message is still unread after two days. In group chats, only when you were @mentioned. Never for muted or archived chats.",
      switches: both("chat_reminders", i.engagement.prefs.chat_reminders),
    });
  }
  const notes = [
    "Pushes for new messages, mentions, comments, replies and follows use the Social switch above. They don't come by email.",
    PUSH_STAYS_ON,
    ...globalNotes(i, true, true),
  ];
  if (!i.engagement.ready) notes.push("Unread message reminders arrive with the next update.");
  return { rows, notes };
}

/** "Product updates": the marketing-email answer and the three engagement categories. */
export function productUpdatesCard(i: EngagementInputs): CardModel {
  const rows: RowSpec[] = [];
  if (i.marketing.ready) {
    rows.push({
      id: "marketing",
      title: "Product update emails",
      desc: "Product updates, feature announcements and offers from Frenz. They're on unless you turn them off, and you can change this any time.",
      switches: [{ id: "marketing-email", label: "Email", on: i.marketing.effective, target: { field: "marketingEmail" } }],
      ...(i.marketing.answer === null ? { hint: "You haven't chosen yet, so these are on." } : {}),
    });
  }
  if (i.engagement.ready) {
    const p = i.engagement.prefs;
    rows.push(
      { id: "onboarding", title: "Getting started", desc: "A welcome and a few tips in your first days.", switches: both("onboarding", p.onboarding) },
      { id: "feature-tips", title: "Things to try", desc: "A suggestion when there's a part of Frenz you haven't used yet.", switches: both("feature_tips", p.feature_tips) },
      { id: "come-back", title: "While you're away", desc: "A note when you haven't been on Frenz for a while.", switches: both("come_back", p.come_back) },
    );
  }
  const notes: string[] = [PUSH_STAYS_ON];
  if (i.marketing.ready && !i.marketing.effective) notes.push("Product update emails are off, so the email switches here have no effect until you turn them back on.");
  notes.push("Product update emails only go to members who have confirmed they're 18 or older. Chat, gift and account emails are not product updates.");
  notes.push(...globalNotes(i, true, true));
  if (!i.engagement.ready || !i.marketing.ready) notes.push("These choices arrive with the next update.");
  return { rows, notes };
}
