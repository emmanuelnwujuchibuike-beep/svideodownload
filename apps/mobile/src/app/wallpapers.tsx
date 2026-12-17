import { PlaceholderState, Screen, ScreenHeader } from "@/components/ui";

export default function WallpapersScreen() {
  return (
    <Screen edges={["bottom"]}>
      <ScreenHeader title="Wallpapers" />
      <PlaceholderState icon="image-outline" title="Native wallpapers" body="The Frenz wallpaper collection will open here, built natively for your phone." />
    </Screen>
  );
}
