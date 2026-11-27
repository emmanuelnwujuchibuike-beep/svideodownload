import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SettingsPage } from "@/features/account/settings-page";
import { NotificationControlCenter } from "@/features/account/notification-control-center";
import { NotificationSettingsEditor } from "@/features/account/notification-settings-editor";
import { GiftNotificationSettings } from "@/features/account/gift-notification-settings";
import { MessageRequestSettings } from "@/features/account/message-request-settings";
import { FriendActivitySettings } from "@/features/account/friend-activity-settings";
import { getFriendActivityPrefs } from "@/lib/social/friend-activity-prefs";
import { OptionalEmailSetting } from "@/features/account/optional-email-setting";
import { PushDevices } from "@/features/notifications/push-devices";
import { MessageAlertSettings, ProductUpdateSettings } from "@/features/account/engagement-settings";
import { getMarketingEmailSetting, getOptionalEmailSetting } from "@/lib/email/consent";
import { getEngagementPrefs } from "@/lib/notifications/campaigns/settings";
import { getMessageEmailSetting } from "@/lib/social/message-email";
import { getGiftNotifyPrefs } from "@/lib/gift/notify-prefs";
import { getMessageRequestPrefs } from "@/lib/social/message-request";
import { getNotificationSettings } from "@/lib/social/notification-settings";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notifications", robots: { index: false, follow: false } };

export default async function NotificationSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [notificationSettings, optionalEmail, giftNotify, messageRequest, messageEmail, engagement, marketing, friendActivity] = await Promise.all([
    getNotificationSettings(user.id),
    getOptionalEmailSetting(user.id),
    getGiftNotifyPrefs(user.id),
    getMessageRequestPrefs(user.id),
    getMessageEmailSetting(user.id),
    getEngagementPrefs(user.id),
    getMarketingEmailSetting(user.id),
    getFriendActivityPrefs(user.id),
  ]);
  // Phase 3: the saved choices AND the global switches, so the cards can say when a global switch silences them
  const engagementInputs = {
    masterEnabled: notificationSettings.masterEnabled,
    pushEnabled: notificationSettings.pushEnabled,
    optionalEmail: optionalEmail.on,
    messageEmail,
    engagement,
    marketing,
  };

  return (
    <SettingsPage title="Notifications" description="Choose what you're alerted about, and how.">
      <NotificationSettingsEditor initial={notificationSettings} />
      {/* Part 11 — optional email, one switch above every per-creator email choice */}
      <OptionalEmailSetting initial={optionalEmail} />
      {/* Phase 3 (0322) — new-message email and the 48-hour unread reminder, push and email each on its own */}
      <MessageAlertSettings inputs={engagementInputs} />
      {/* Phase 3 (0322) — product-update emails (owner decision D1: on until turned off) and the three engagement kinds */}
      <ProductUpdateSettings inputs={engagementInputs} />
      {/* Frenz Gift Coin Part 4.1 — sticker gifts: push and email, each on its own */}
      <GiftNotificationSettings initial={giftNotify} />
      {/* 0295 — message requests from people you don't follow: push and email, each on its own, never the message */}
      <MessageRequestSettings initial={messageRequest} />
      {/* 0328 — friend activity: push on by default, email off unless the member turns it on */}
      <FriendActivitySettings initial={friendActivity} />
      {/* Feature 20 Part 5 — Delivery Rules, suggestions, profiles, backup (saves tap by tap) */}
      <NotificationControlCenter initialRules={notificationSettings.rules} />
      {/* Feature 20 Part 6 — where pushes land, and how the last one went */}
      <PushDevices />
    </SettingsPage>
  );
}
