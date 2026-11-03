import { describe, expect, it } from "vitest";

import { hrefFor, iconFor, isActorType, verbFor } from "@/features/notifications/meta";
import { defaultHrefFor, safeInternalHref } from "@/lib/notifications/destinations";
import { NOTIFICATIONS } from "@/lib/platform/notifications-registry";

/*
  The Notification Center for the four engagement types (Phase 3, 0322): an icon of their own, a sentence that is
  never the generic "sent you a notification", the right actor rule, and a link that opens a real in-app page.
*/

const TYPES = ["welcome", "feature_tip", "come_back", "chat_reminder"] as const;

describe("the four engagement types in the Notification Center", () => {
  it.each(TYPES)("%s has its own icon and wording", (t) => {
    expect(iconFor(t).displayName ?? iconFor(t).name).not.toBe("Bell");
    expect(verbFor(t)).not.toBe("sent you a notification");
    expect(verbFor(t).length).toBeLessThanOrEqual(60);
  });

  it("the product's own nudges have no actor; a chat reminder keeps its sender", () => {
    for (const t of ["welcome", "feature_tip", "come_back"] as const) expect(isActorType(t)).toBe(false);
    expect(isActorType("chat_reminder")).toBe(true);
    expect(verbFor("chat_reminder")).toBe("sent you a message you haven't read yet");
  });

  it("links open a real page: the row's own link first (the secret thread), then the chat, then the inbox", () => {
    expect(hrefFor({ type: "chat_reminder", actor: null, postId: null, conversationId: "c1", href: "/messages/secret/c1" })).toBe("/messages/secret/c1");
    expect(hrefFor({ type: "chat_reminder", actor: null, postId: null, conversationId: "c1" })).toBe("/messages/c1");
    expect(hrefFor({ type: "chat_reminder", actor: null, postId: null })).toBe("/messages");
    for (const t of ["welcome", "feature_tip", "come_back"] as const) expect(hrefFor({ type: t, actor: null, postId: null })).toBe("/home");
  });

  it("every type keeps an in-app destination (nothing existing changed)", () => {
    for (const n of NOTIFICATIONS) expect(safeInternalHref(defaultHrefFor(n.id)), n.id).toMatch(/^\//);
  });
});
