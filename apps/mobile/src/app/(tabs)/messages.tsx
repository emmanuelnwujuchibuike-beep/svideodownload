import { Card, EmptyState, Screen, ScreenHeader } from "@/components/ui";

export default function MessagesScreen() {
  return (
    <Screen band>
      <ScreenHeader title="Messages" />
      <Card>
        <EmptyState
          icon="chatbubbles-outline"
          title="Your chats live here"
          body="Message friends, share reels and keep your streaks going — chats are coming to the app soon."
        />
      </Card>
    </Screen>
  );
}
