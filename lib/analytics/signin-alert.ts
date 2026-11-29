import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { SITE_URL } from "@/lib/site";
import { resolveAdminUserIds } from "@/lib/support/chat";

/**
 * Notify every admin by PUSH that a user just signed in, with their details.
 * Push only — the owner turned the per-sign-in email off (11-28). Reuses the
 * same admin-fanout the Support inbox uses. Best-effort; never throws.
 */
export interface SignInDetails {
  name: string;
  handle: string | null;
  email: string | null;
  plan: string;
  country: string | null;
  city: string | null;
  device: string;
  browser: string;
  os: string;
  when: string;
}

export async function notifyAdminsOfSignIn(d: SignInDetails): Promise<void> {
  const where = [d.city, d.country].filter(Boolean).join(", ");

  // Push to every admin.
  try {
    const adminIds = await resolveAdminUserIds();
    await Promise.all(
      adminIds.map((id) =>
        sendSmartPush(
          id,
          {
            title: `Sign-in · ${d.name}`,
            body: `${d.handle ? `@${d.handle} · ` : ""}${d.plan}${where ? ` · ${where}` : ""} · ${d.device}/${d.browser}`,
            url: `${SITE_URL}/admin`,
            tag: "signin",
          },
          "high",
          "system",
          // A sign-in IS a security event, and typing it as one is what makes the
          // stored copy open the security surface when tapped.
          { type: "security_login" },
        ).catch(() => {}),
      ),
    );
  } catch {
    /* push is best-effort */
  }

  // No email: the owner (11-28) wants sign-ins as a push notification only —
  // an email on every sign-in flooded the admin inbox.
}
