import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SettingsPage } from "@/features/account/settings-page";
import { StorySettingsPanel } from "@/features/account/story-settings-panel";
import { readStorySettings } from "@/lib/social/story-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Stories", robots: { index: false, follow: false } };

/** /account/stories — who sees your stories, who is hidden from them, who can reply, and resharing (0313). */
export default async function StorySettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/account/stories");

  const settings = await readStorySettings(createAdminClient(), user.id);

  return (
    <SettingsPage title="Stories" description="Who sees your stories, who can reply, and who can share them." bare>
      <StorySettingsPanel initial={settings} />
    </SettingsPage>
  );
}
