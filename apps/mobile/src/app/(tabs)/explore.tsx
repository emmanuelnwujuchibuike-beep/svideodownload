import { PlaceholderState, Screen, ScreenHeader } from "@/components/ui";

export default function ExploreScreen() {
  return (
    <Screen>
      <ScreenHeader title="Explore" />
      <PlaceholderState icon="compass-outline" title="Explore and search" body="Trending posts, reels and people to discover will live here." />
    </Screen>
  );
}
