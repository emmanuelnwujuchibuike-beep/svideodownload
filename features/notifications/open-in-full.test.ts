import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { hrefFor, isContentHref, notificationDetailHref } from "./meta";

/*
  Owner, 2026-11-27 (screenshot of the bell): notifications "just go to the feed page instead of opening the
  notification in full. And even if I click on see all, and click on the notification it still goes to the feed page
  instead of opening the notification fully in all details and so users can read clearly and see details of it."
*/
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("a notification that is not about a post, a chat or a person opens IN FULL", () => {
  it("an admin sign-in alert / a download result (linked to the dashboard) → the notification itself, not the feed", () => {
    expect(hrefFor({ id: ID, type: "security_login", actor: null, postId: null, href: "/admin" })).toBe(`/notifications/${ID}`);
    expect(hrefFor({ id: ID, type: "download_completed" as never, actor: null, postId: null, href: "/" })).toBe(`/notifications/${ID}`);
    expect(hrefFor({ id: ID, type: "payment_successful", actor: null, postId: null, href: "/account/plan" })).toBe(`/notifications/${ID}`);
  });
  it("teeth: about a post, a chat, a person or a wallpaper → straight there, as before", () => {
    expect(hrefFor({ id: ID, type: "like", actor: { handle: "kylie" }, postId: "p1" })).toBe("/p/p1");
    expect(hrefFor({ id: ID, type: "message", actor: { handle: "kylie" }, postId: null, conversationId: "c1" })).toBe("/messages/c1");
    expect(hrefFor({ id: ID, type: "follow", actor: { handle: "kylie" }, postId: null })).not.toContain("/notifications/");
    expect(hrefFor({ id: ID, type: "wallpaper_download", actor: { handle: "kylie" }, postId: null, href: "/wallpapers?w=w1" })).toBe("/wallpapers?w=w1");
    expect(isContentHref("/home")).toBe(false);
    expect(notificationDetailHref("a b")).toBe("/notifications/a%20b");
  });
  it("the bell, the live banner and the Notification Center cards all use it", () => {
    expect(src("features/app-shell/notification-bell.tsx")).toContain("const href = hrefFor(n);");
    expect(src("features/notifications/banner.ts")).toContain("href: hrefFor(n)");
    const card = src("features/notifications/notification-card.tsx");
    expect(card).toContain("return id ? notificationDetailHref(id) : g.href;");
  });
});

describe("the full view", () => {
  const page = src("app/(app)/notifications/[id]/page.tsx");
  const lib = src("lib/social/notification-detail.ts");
  it("only the member's OWN notification — the id in the URL is never a permission", () => {
    expect(lib).toContain('.eq("id", id).eq("user_id", userId)');
    expect(page).toContain("getNotificationDetail(user.id, id)");
  });
  it("every word, wrapped — never cut to one line — and one button to the page it relates to", () => {
    const view = src("features/notifications/notification-detail-view.tsx");
    expect(view).toContain("whitespace-pre-wrap break-words");
    expect(view).toContain("{openLabel}");
    expect(lib).toContain('"/admin": "Open admin dashboard"');
  });
  it("opening it marks it read, and a cleared one is a sentence — never a 404 for a member", () => {
    expect(lib).toContain('update({ read: true })');
    expect(page).not.toContain("notFound(");
    expect(page).toContain("This notification is no longer available");
  });
});
