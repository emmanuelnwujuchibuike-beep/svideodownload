import { ChannelSwitchCard } from "@/features/account/channel-switch-card";
import { type EngagementInputs, messageAlertsCard, productUpdatesCard } from "@/features/account/engagement-settings-model";

/**
 * The two Phase 3 cards on /account/notifications (server components — the words and the starting positions
 * are rendered on the server; only ChannelSwitchCard runs in the browser). See engagement-settings-model.ts.
 */
export function MessageAlertSettings({ inputs }: { inputs: EngagementInputs }) {
  const m = messageAlertsCard(inputs);
  return <ChannelSwitchCard id="msgalerts" title="Messages" blurb="How chats reach you when you're not in them." rows={m.rows} notes={m.notes} />;
}

export function ProductUpdateSettings({ inputs }: { inputs: EngagementInputs }) {
  const m = productUpdatesCard(inputs);
  return <ChannelSwitchCard id="productupdates" title="Product updates" blurb="News from Frenz itself — new features, tips and offers. Separate from anything a person sends you." rows={m.rows} notes={m.notes} />;
}
