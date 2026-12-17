import { PlaceholderState, Screen, ScreenHeader } from "@/components/ui";

export default function MessagesScreen() {
  return (
    <Screen>
      <ScreenHeader title="Messages" />
      <PlaceholderState icon="chatbubbles-outline" title="Your chats" body="Conversations with your friends will appear here. The chat routes need native sign-in support first." />
    </Screen>
  );
}
