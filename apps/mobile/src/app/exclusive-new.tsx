/**
 * A new Exclusive post, from the app (owner 2026-12-19: "build exclusive posting in the app"). The website's composer
 * (features/sub) in native form: photos and videos (up to 10), a caption, who can see the post exists, how blurry its
 * public preview is, and Mature (18+, never sexual). Files go straight to the creator's private folder
 * (features/exclusive/exclusive-upload.ts); the server reads each one back before publishing and makes the blurred
 * preview itself. Subscribers are told after it's posted.
 *
 * App Review 3.1.1: nothing here names a price or a way to buy — it only says who can see the post.
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Image, Pressable, View } from "react-native";

import { Field, FormGroup, SwitchRow } from "@/components/forms";
import { ProgressBar } from "@/components/ProgressBar";
import { AppText, Button, Icon, Notice, Screen, Segmented } from "@/components/ui";
import { pickMedia, type PickedMedia } from "@/features/create/upload";
import { AUDIENCE_HELP, composeProblem, EXCLUSIVE_CAPTION_MAX, EXCLUSIVE_MAX_MEDIA, EXCLUSIVE_POST_RULE, type Audience, type Blur } from "@/features/exclusive/exclusive-compose";
import { openRefusal } from "@/features/exclusive/exclusive-rules";
import { uploadExclusiveMedia } from "@/features/exclusive/exclusive-upload";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Sending = { stage: "upload"; fraction: number } | { stage: "publish" } | null;

export default function NewExclusivePost() {
  const { theme } = useTheme();
  const router = useRouter();
  const [files, setFiles] = useState<PickedMedia[]>([]);
  const [caption, setCaption] = useState("");
  const [audience, setAudience] = useState<Audience>("locked");
  const [blur, setBlur] = useState<Blur>("medium");
  const [mature, setMature] = useState(false);
  const [sending, setSending] = useState<Sending>(null);
  const [error, setError] = useState<string | null>(null);

  const problem = composeProblem(files, caption);

  const add = async () => {
    setError(null);
    try {
      const picked = await pickMedia({ source: "library", filter: "any", max: EXCLUSIVE_MAX_MEDIA - files.length });
      if (picked?.length) setFiles((f) => [...f, ...picked].slice(0, EXCLUSIVE_MAX_MEDIA));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Your photos couldn't be opened.");
    }
  };

  const post = async () => {
    if (problem || sending) return;
    setError(null);
    setSending({ stage: "upload", fraction: 0 });
    try {
      const media = await uploadExclusiveMedia(files, (fraction) => setSending({ stage: "upload", fraction }));
      setSending({ stage: "publish" });
      await getApi().createExclusivePost({ caption: caption.trim() || null, media, audience, mature, ...(audience === "locked" ? { blurLevel: blur } : {}) });
      setSending(null);
      Alert.alert("Posted to Exclusive", "Your subscribers are being told now.", [{ text: "Done", onPress: () => router.back() }]);
    } catch (e) {
      setSending(null);
      if (openRefusal(e) === "age") {
        Alert.alert("Confirm your age", "Only people who have confirmed they're 18 or older can post Mature content.", [
          { text: "Not now", style: "cancel" },
          { text: "Confirm my age", onPress: () => router.push("/age") },
        ]);
        return;
      }
      setError(e instanceof Error && e.message ? e.message : "Couldn't post that. Try again.");
    }
  };

  const busy = !!sending;

  return (
    <Screen edges={[]}>
      <View style={{ gap: theme.spacing.lg, paddingTop: theme.spacing.md, paddingBottom: theme.spacing.xxl }}>
        <FormGroup title="Photos and videos" note={`Up to ${EXCLUSIVE_MAX_MEDIA}. Videos can be long; big ones upload in pieces.`}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: theme.spacing.md }}>
            {files.map((f) => (
              <View key={f.localId} style={{ width: 84, height: 105, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill }}>
                <Image source={{ uri: f.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors />
                {f.kind === "video" ? (
                  <View style={{ position: "absolute", left: 6, bottom: 6 }}>
                    <Icon name="play" size={14} color={theme.colors.onGradient} />
                  </View>
                ) : null}
                {busy ? null : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove"
                    hitSlop={6}
                    onPress={() => setFiles((all) => all.filter((x) => x.localId !== f.localId))}
                    style={{ position: "absolute", top: 4, right: 4, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.mediaScrim }}
                  >
                    <Icon name="close" size={14} color={theme.colors.onGradient} />
                  </Pressable>
                )}
              </View>
            ))}
            {files.length < EXCLUSIVE_MAX_MEDIA && !busy ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add photos or videos"
                onPress={() => void add()}
                style={({ pressed }) => ({ width: 84, height: 105, borderRadius: theme.radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, alignItems: "center", justifyContent: "center", gap: 4, opacity: pressed ? 0.7 : 1 })}
              >
                <Icon name="add" size={24} color={theme.colors.accentInk} />
                <AppText variant="caption" tone="accent">
                  Add
                </AppText>
              </Pressable>
            ) : null}
          </View>
        </FormGroup>

        <Field label="Caption" value={caption} onChange={setCaption} max={EXCLUSIVE_CAPTION_MAX} multiline placeholder="Tell your subscribers what this is" hint="Only your subscribers see the caption." />

        <View style={{ gap: theme.spacing.sm }}>
          <Segmented<Audience>
            label="Who can see this post exists"
            value={audience}
            onChange={setAudience}
            options={[
              { value: "locked", label: "Blurred preview", icon: "lock-closed-outline" },
              { value: "hidden", label: "Subscribers only", icon: "eye-off-outline" },
            ]}
          />
          <AppText variant="caption" tone="secondary">
            {AUDIENCE_HELP[audience]}
          </AppText>
        </View>

        {audience === "locked" ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Segmented<Blur>
              label="How blurry the preview is"
              value={blur}
              onChange={setBlur}
              options={[
                { value: "light", label: "Light" },
                { value: "medium", label: "Medium" },
                { value: "strong", label: "Strong" },
              ]}
            />
            <AppText variant="caption" tone="secondary">
              The preview is made on our servers from your first photo or video&apos;s first frame.
            </AppText>
          </View>
        ) : null}

        <FormGroup>
          <SwitchRow title="Mature (18+)" detail="Violence, strong language or other adult themes. Only people who confirmed they're 18+ and turned Mature on can open it." value={mature} onChange={setMature} disabled={busy} last />
        </FormGroup>

        <Notice tone="info">{EXCLUSIVE_POST_RULE}</Notice>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {sending?.stage === "upload" ? <ProgressBar value={sending.fraction} label={`Uploading… ${Math.round(sending.fraction * 100)}%`} /> : null}
        {sending?.stage === "publish" ? <ProgressBar value={null} label="Checking your files and posting…" /> : null}

        <Button label="Post to Exclusive" icon="lock-closed" onPress={() => void post()} loading={busy} disabled={!!problem || busy} />
        {problem && files.length ? (
          <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
            {problem}
          </AppText>
        ) : null}
      </View>
    </Screen>
  );
}
