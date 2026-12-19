/**
 * The Reel and Story composers (the website's features/create/surfaces/reel-composer.tsx and story-composer.tsx):
 * one file, a caption, then the file uploads (with its first frame as the cover for a video) and POST /api/stories
 * publishes it. A reel must be a video; a story is a photo or video that disappears in 24 hours and can go to
 * everyone or to close friends only. A reel can be marked Mature (covered for people who haven't turned mature posts
 * on); a story can't — stories have no cover, so the server refuses mature stories (app/api/stories/route.ts).
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";

import { FormGroup, SwitchRow } from "@/components/forms";
import { AppText, Button, Icon, Notice, Screen, ScreenHeader } from "@/components/ui";
import { refreshStoryRings } from "@/features/stories/story-store";
import { getApi } from "@/lib/api";
import { GlassSurface } from "@/components/Glass";
import { useTheme } from "@/theme/ThemeProvider";

import { MediaPreview, PickButtons, ProgressLine } from "./CreateParts";
import { clampWords, countWords, REEL_CAPTION_MAX_CHARS, REEL_CAPTION_MAX_WORDS, STORY_CAPTION_MAX, storyProblem } from "./media-rules";
import { MATURE_DETAIL } from "./mature";
import { pickMedia, uploadFile, uploadVideoCover, type PickedMedia } from "./upload";

export function SingleComposer({ mode }: { mode: "reel" | "story" }) {
  const { theme } = useTheme();
  const router = useRouter();
  const reel = mode === "reel";
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<{ label: string; fraction: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mature, setMature] = useState(false);

  const pick = async (source: "library" | "camera") => {
    setError(null);
    try {
      const got = await pickMedia({ source, filter: reel ? "video" : "any", max: 1 });
      const m = got?.[0];
      if (!m) return;
      const bad = storyProblem(m, reel);
      if (bad) return setError(bad);
      setMedia(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your photos couldn't be opened. Try again.");
    }
  };

  const share = async (audience?: "everyone" | "close_friends") => {
    if (!media?.kind) return;
    setError(null);
    setBusy({ label: "Uploading…", fraction: 0 });
    try {
      const kind = media.kind === "video" ? "video" : "image";
      const url = await uploadFile(media.uri, media.mime, kind, (f) => setBusy({ label: `Uploading ${Math.round(f * 100)}%`, fraction: f }), media.sizeBytes);
      setBusy({ label: "Finishing…", fraction: 1 });
      const cover = kind === "video" ? await uploadVideoCover(media.uri, media.durationMs) : null;
      setBusy({ label: "Publishing…", fraction: 1 });
      const res = await getApi().publishStory({
        mediaUrl: url,
        mediaKind: kind,
        caption: caption.trim() || undefined,
        thumbnailUrl: kind === "image" ? url : (cover ?? undefined),
        destination: reel ? "reel" : "story",
        mediaWidth: media.width,
        mediaHeight: media.height,
        ...(audience ? { audience } : {}),
        ...(reel && mature ? { mature: true } : {}),
      });
      setBusy(null);
      // your ring shows on the feed straight away (features/stories/story-store.ts)
      if (!reel && res.storyId) void refreshStoryRings();
      Alert.alert(reel ? "Your reel is up" : audience === "close_friends" ? "Shared with close friends" : "Added to your story");
      if (reel && res.postId) router.replace(`/post/${res.postId}`);
      else router.back();
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error && e.message ? e.message : "Couldn't publish. Try again.");
    }
  };

  const max = reel ? REEL_CAPTION_MAX_CHARS : STORY_CAPTION_MAX;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={[]}>
        <ScreenHeader title={reel ? "New reel" : "Add to story"} subtitle={reel ? "Videos up to 100 MB" : "One photo or video. Disappears in 24 hours."} />
        {media ? (
          <View>
            <MediaPreview media={media} height={reel ? 480 : 420} />
            {busy ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove"
                onPress={() => setMedia(null)}
                style={{ position: "absolute", right: 10, top: 10 }}
              >
                <GlassSurface dark interactive style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="close" size={18} color={theme.colors.onMedia} />
                </GlassSurface>
              </Pressable>
            )}
          </View>
        ) : (
          <PickButtons onPick={(s) => void pick(s)} videoOnly={reel} />
        )}

        <View style={{ gap: 6 }}>
          <TextInput
            accessibilityLabel="Caption"
            value={caption}
            onChangeText={(v) => setCaption(reel ? clampWords(v) : v)}
            maxLength={max}
            multiline={reel}
            placeholder={reel ? "Write a caption…" : "Add a caption…"}
            placeholderTextColor={theme.colors.textSecondary}
            style={{
              minHeight: reel ? 90 : 48,
              borderRadius: theme.radius.md,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              paddingHorizontal: 14,
              paddingTop: reel ? 12 : 0,
              textAlignVertical: reel ? "top" : "center",
              color: theme.colors.text,
              fontSize: 16,
            }}
          />
          {reel ? (
            <AppText variant="caption" tone="secondary" style={{ textAlign: "right" }}>
              {countWords(caption)}/{REEL_CAPTION_MAX_WORDS} words
            </AppText>
          ) : null}
        </View>

        {reel ? (
          <FormGroup>
            <SwitchRow title="18+ content" detail={MATURE_DETAIL} value={mature} onChange={setMature} disabled={!!busy} last />
          </FormGroup>
        ) : null}

        {error ? <Notice tone="error">{error}</Notice> : null}
        {busy ? <ProgressLine fraction={busy.fraction} label={busy.label} /> : null}

        {reel ? (
          <Button label="Share reel" onPress={() => void share()} disabled={!media || !!busy} />
        ) : (
          <View style={{ flexDirection: "row", gap: theme.spacing.md }}>
            <View style={{ flex: 1 }}>
              <Button label="Close friends" variant="outline" icon="star" onPress={() => void share("close_friends")} disabled={!media || !!busy} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Your story" onPress={() => void share("everyone")} disabled={!media || !!busy} />
            </View>
          </View>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
