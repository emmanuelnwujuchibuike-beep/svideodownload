import { PlaceholderState, Screen, ScreenHeader } from "@/components/ui";

export default function CreateScreen() {
  return (
    <Screen>
      <ScreenHeader title="Create" />
      <PlaceholderState icon="add-circle-outline" title="Post something" body="Photos, videos, reels and stories — posting from the app comes in a later phase." />
    </Screen>
  );
}
