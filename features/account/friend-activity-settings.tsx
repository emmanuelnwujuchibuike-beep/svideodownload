"use client";

import { PushEmailSwitches } from "@/features/account/push-email-switches";

/**
 * 0328 (owner, 2026-11-27): "Friend activity" — when someone you talk to posts or adds a story. Push is ON by default,
 * email is OFF by default and the member opts in. Each saved on its own (see PushEmailSwitches).
 */
export function FriendActivitySettings({ initial }: { initial: { push: boolean; email: boolean; ready: boolean } }) {
  return (
    <PushEmailSwitches
      id="friend-activity"
      title="Friend activity"
      blurb="When someone you chat or interact with posts or adds to their story."
      initial={initial}
      keys={{ push: "friendActivityPush", email: "friendActivityEmail" }}
      labels={{
        push: { title: "Friend activity push notifications", desc: "An alert on your devices. Your notification, push and quiet-hours settings still apply." },
        email: { title: "Friend activity emails", desc: "Off unless you turn it on. Turning off optional emails turns these off too." },
      }}
    />
  );
}
