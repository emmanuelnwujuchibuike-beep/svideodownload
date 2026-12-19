/**
 * Frenz AI · Text to Video and Image to Video (?mode=image: a photo the clip starts on) — describe a scene, see the server's price, generate, and watch it here. The same routes
 * as the website (/api/ai/video/quote, /api/ai/video/jobs, /api/ai/jobs) with the app's sign-in. On iPhone it makes
 * the complimentary video only and shows no price — nothing is sold there (video-rules.ts; the server enforces it).
 */
import { FrenzsaveError, type AiImageToVideoInput, type AiJob, type AiQuoteAnswer, type AiTextToVideoInput } from "@frenzsave/sdk";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ChoiceChips, SwitchRow } from "@/components/forms";
import { AppText, Button, Card, Icon, Notice, Screen, ScreenHeader } from "@/components/ui";
import { ensureAiConsent } from "@/features/ai/ai-consent";
import { uploadAiPhoto } from "@/features/ai/ai-upload";
import { ASPECTS, canGenerate, DURATIONS, FREE_VIDEO, freeOnly, IOS_FREE_LINE, phaseOf, pollDelay, priceLine, PROMPT_MAX, RESOLUTIONS, statusText } from "@/features/ai/video-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const errText = (e: unknown, fallback: string) => (e instanceof FrenzsaveError && e.message && e.code !== "network" && e.code !== "timeout" ? e.message : fallback);

export default function AiVideoScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const iphone = freeOnly(Platform.OS);

  // a prompt typed on the Create page comes along
  const params = useLocalSearchParams<{ prompt?: string; mode?: string }>();
  const photoMode = params.mode === "image";
  const feature = photoMode ? "image_to_video" : "text_to_video";
  // Image to Video: the photo, uploaded the moment it's picked (its link is what the job starts from)
  const [photo, setPhoto] = useState<{ uri: string; url: string | null; busy: boolean; error: string | null } | null>(null);
  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    setPhoto({ uri: a.uri, url: null, busy: true, error: null });
    try {
      const url = await uploadAiPhoto(a.uri, a.mimeType ?? "image/jpeg");
      setPhoto((p) => (p?.uri === a.uri ? { ...p, url, busy: false } : p));
    } catch (e) {
      setPhoto((p) => (p?.uri === a.uri ? { ...p, busy: false, error: e instanceof Error && e.message ? e.message : "The photo didn't upload. Try again." } : p));
    }
  };
  const [prompt, setPrompt] = useState(() => (params.prompt ?? "").slice(0, PROMPT_MAX));
  const [seconds, setSeconds] = useState<string>(iphone ? FREE_VIDEO.seconds : "5");
  const [aspect, setAspect] = useState<"9:16" | "16:9" | "1:1">("9:16");
  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]>(FREE_VIDEO.resolution);
  const [sound, setSound] = useState<boolean>(FREE_VIDEO.sound);
  const input: AiTextToVideoInput | AiImageToVideoInput = useMemo(() => {
    const options = { durationSeconds: Number(seconds), aspectRatio: aspect, resolution, audio: sound ? ("native" as const) : ("off" as const) };
    return photoMode ? { firstFrameUrl: photo?.url ?? "", ...(prompt.trim() ? { prompt: prompt.trim() } : {}), options } : { prompt: prompt.trim(), options };
  }, [photoMode, photo?.url, prompt, seconds, aspect, resolution, sound]);

  // the price is the server's; re-asked when a priced setting changes (the words don't change it)
  const [quote, setQuote] = useState<AiQuoteAnswer | null>(null);
  // ready to price: a description (Text to Video) or an uploaded photo (Image to Video)
  const hasPrompt = photoMode ? !!photo?.url : prompt.trim().length > 0;
  useEffect(() => {
    if (!hasPrompt || auth.status !== "signed-in") return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      getApi()
        .aiVideoQuote(input, ctl.signal, feature)
        .then(setQuote, (e: unknown) => !ctl.signal.aborted && setQuote({ ok: false, reason: errText(e, "This can't be priced right now.") }));
    }, 400);
    return () => (clearTimeout(t), ctl.abort());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- priced settings only
  }, [hasPrompt, photo?.url, seconds, aspect, resolution, sound, auth.status]);

  // one key per request, kept across retries so a lost reply can never pay twice; a new request gets a new key
  const fingerprint = JSON.stringify(input);
  const [key, setKey] = useState<{ for: string; id: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<AiJob | null>(null);
  const [startedAt, setStartedAt] = useState(0);

  const generate = async () => {
    if (submitting || !canGenerate(Platform.OS, quote) || !quote?.ok) return;
    if (!(await ensureAiConsent(router))) return;
    const k = key?.for === fingerprint ? key : { for: fingerprint, id: randomUUID() };
    setKey(k);
    setSubmitting(true);
    setError(null);
    try {
      const { jobId } = await getApi().startAiVideo(input, k.id, quote.quote.totalCents, feature);
      setKey(null);
      setStartedAt(Date.now());
      setJob(await getApi().aiJob(jobId));
    } catch (e) {
      setError(errText(e, "We couldn't reach the service. Check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  };

  // follow a running job until it ends
  useEffect(() => {
    if (!job || phaseOf(job.status) !== "running") return;
    let live = true;
    const t = setTimeout(() => {
      getApi()
        .aiJob(job.id)
        .then((j) => live && setJob(j), () => live && setJob({ ...job }));
    }, pollDelay(Date.now() - startedAt));
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [job, startedAt]);

  if (auth.status !== "signed-in") {
    return (
      <Screen>
        <ScreenHeader title={photoMode ? "Image to video" : "Text to video"} />
        <Notice>Frenz AI is for members. Sign in to make videos.</Notice>
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </Screen>
    );
  }

  const running = !!job && phaseOf(job.status) === "running";
  return (
    <Screen>
      <ScreenHeader title={photoMode ? "Image to video" : "Text to video"} subtitle={photoMode ? "Bring a photo to life" : "Describe it and Frenz AI makes the video"} />
      <View style={{ gap: theme.spacing.lg }}>
          {iphone ? <Notice>{IOS_FREE_LINE}</Notice> : null}
          {photoMode ? (
            <Pressable accessibilityRole="button" accessibilityLabel={photo ? "Change the photo" : "Add a photo"} onPress={() => void pickPhoto()} disabled={photo?.busy}>
              <Card>
                {photo ? (
                  <View style={{ gap: 8 }}>
                    <Image source={{ uri: photo.uri }} style={{ width: "100%", aspectRatio: 4 / 5, borderRadius: theme.radius.md, backgroundColor: theme.colors.fill }} resizeMode="cover" />
                    <AppText variant="caption" tone={photo.error ? "danger" : "secondary"} style={{ textAlign: "center" }}>
                      {photo.error ?? (photo.busy ? "Uploading…" : "Tap to change the photo")}
                    </AppText>
                  </View>
                ) : (
                  <View style={{ alignItems: "center", gap: 8, paddingVertical: theme.spacing.xl }}>
                    <Icon name="image-outline" size={34} color={theme.colors.accentInk} />
                    <AppText variant="bodyStrong">Add a photo</AppText>
                    <AppText variant="caption" tone="secondary">JPEG or PNG. The video starts on it.</AppText>
                  </View>
                )}
              </Card>
            </Pressable>
          ) : null}
          <Card>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              maxLength={PROMPT_MAX}
              multiline
              placeholder={photoMode ? "Optional: what happens, like \"she turns and smiles\"…" : "A golden retriever surfing a wave at sunset, slow motion…"}
              placeholderTextColor={theme.colors.textSecondary}
              accessibilityLabel={photoMode ? "What happens in the video (optional)" : "Describe your video"}
              style={{ minHeight: 110, color: theme.colors.text, fontSize: 16, textAlignVertical: "top" }}
            />
            <AppText variant="caption" tone="secondary" style={{ alignSelf: "flex-end" }}>
              {prompt.length}/{PROMPT_MAX}
            </AppText>
          </Card>
          {!iphone ? <ChoiceChips label="Length" options={DURATIONS.map((d) => ({ value: String(d), label: `${d} sec` }))} value={seconds} onChange={(v) => v && setSeconds(v)} /> : null}
          <ChoiceChips label="Shape" options={ASPECTS} value={aspect} onChange={(v) => v && setAspect(v)} />
          {!iphone ? (
            <>
              <ChoiceChips label="Quality" options={RESOLUTIONS.map((r) => ({ value: r, label: r === "4k" ? "4K" : r }))} value={resolution} onChange={(v) => v && setResolution(v)} />
              <Card>
                <SwitchRow title="Sound" detail="Generated audio to match the scene." value={sound} onChange={setSound} last />
              </Card>
            </>
          ) : null}
          {hasPrompt && quote ? (
            <AppText variant="caption" tone={quote.ok ? "secondary" : "danger"} style={{ textAlign: "center" }}>
              {priceLine(quote, Platform.OS)}
            </AppText>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button label={running ? "Making your video…" : "Generate"} icon="film-outline" loading={submitting} disabled={!hasPrompt || !canGenerate(Platform.OS, quote) || running} onPress={() => void generate()} />
          <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
            Made by AI, so check it before you share. Frenz AI follows the AI Use Policy.
          </AppText>
      </View>
      {job ? <JobCard job={job} /> : null}
      <History />
    </Screen>
  );
}

/** A job: its progress while it runs, the video once it's ready, or the server's reason it failed. */
function JobCard({ job }: { job: AiJob }) {
  const { theme } = useTheme();
  const phase = phaseOf(job.status);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (phase !== "done") return;
    let live = true;
    getApi()
      .aiResultUrl(job.id)
      .then((u) => live && setUrl(u), (e: unknown) => live && setFailed(errText(e, "This video couldn't be opened.")));
    return () => {
      live = false;
    };
  }, [phase, job.id]);
  return (
    <Card>
      <View style={{ gap: theme.spacing.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {phase === "running" ? <ActivityIndicator color={theme.colors.brand} /> : <Icon name={phase === "done" ? "checkmark-circle" : "alert-circle"} size={20} color={phase === "done" ? theme.colors.brand : theme.colors.danger} />}
          <AppText variant="bodyStrong">{statusText(job)}</AppText>
        </View>
        {phase === "running" ? (
          <AppText variant="caption" tone="secondary">
            Videos take a few minutes. You can leave this screen — it keeps going and shows up in Your videos.
          </AppText>
        ) : null}
        {url ? <ResultVideo url={url} /> : failed ? <AppText tone="danger">{failed}</AppText> : phase === "done" ? <ActivityIndicator color={theme.colors.textSecondary} /> : null}
      </View>
    </Card>
  );
}

function ResultVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
  });
  return (
    <View style={{ gap: 6 }}>
      <VideoView player={player} style={{ width: "100%", aspectRatio: 9 / 16, maxHeight: 520, borderRadius: 16 }} contentFit="contain" nativeControls allowsPictureInPicture={false} />
      <AppText variant="caption" tone="secondary">Made with Frenz AI</AppText>
    </View>
  );
}

/** Your recent Text to Video jobs; tap one to watch it. */
function History() {
  const { theme } = useTheme();
  const [jobs, setJobs] = useState<AiJob[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .aiJobs(null, ctl.signal)
      .then((r) => setJobs(r.jobs.filter((j) => j.feature === "ai_text_to_video" || j.feature === "ai_image_to_video")), () => !ctl.signal.aborted && setJobs([]));
    return () => ctl.abort();
  }, []);
  if (!jobs?.length) return null;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <AppText variant="title">Your videos</AppText>
      {jobs.map((j) => (
        <View key={j.id} style={{ gap: theme.spacing.sm }}>
          <Pressable
            accessibilityRole="button"
            disabled={phaseOf(j.status) !== "done"}
            onPress={() => setOpen(open === j.id ? null : j.id)}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: theme.spacing.md, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface }}
          >
            <Icon name={phaseOf(j.status) === "done" ? "play-circle" : phaseOf(j.status) === "running" ? "time-outline" : "alert-circle-outline"} size={22} color={theme.colors.accentInk} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{statusText(j)}</AppText>
              <AppText variant="caption" tone="secondary">
                {new Date(j.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </AppText>
            </View>
          </Pressable>
          {open === j.id ? <JobCard job={j} /> : null}
        </View>
      ))}
    </View>
  );
}
