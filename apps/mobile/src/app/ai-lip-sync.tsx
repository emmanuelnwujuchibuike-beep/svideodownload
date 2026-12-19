/**
 * Frenz AI · Lip Sync — the website's tool (app/(marketing)/ai/lip-sync) in the app, on the same routes with the app's
 * sign-in: pick a video, then type what they should say (in a chosen voice) or pick an audio file; the server quotes;
 * Generate opens the job, uploads the files to the server's signed targets, and starts it. On iPhone only a free
 * (complimentary) lip sync starts and no price is shown (features/ai/lip-sync-rules.ts; the server enforces it too).
 */
import { FrenzsaveError, type AiJob, type LipSyncConfigView, type LipSyncQuoteAnswer } from "@frenzsave/sdk";
import { randomUUID } from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { createUploadTask, FileSystemUploadType } from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ChoiceChips } from "@/components/forms";
import { ProgressBar } from "@/components/ProgressBar";
import { AppText, Button, Card, Icon, Notice, Screen, ScreenHeader } from "@/components/ui";
import { ensureAiConsent } from "@/features/ai/ai-consent";
import { JobCard } from "@/features/ai/AiJobCard";
import { FreeGift } from "@/features/ai/FreeGift";
import { lipSyncFreeAvailable } from "@/features/ai/free-gift";
import { canStartLipSync, lipSyncPriceLine, lipSyncSpan } from "@/features/ai/lip-sync-rules";
import { phaseOf, pollDelay } from "@/features/ai/video-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Video = { uri: string; name: string; mime: string; size: number; durationMs: number; width: number; height: number };
type Audio = { uri: string; name: string; mime: string; size: number };

const errText = (e: unknown, fallback: string) => (e instanceof FrenzsaveError && e.message && e.code !== "network" && e.code !== "timeout" ? e.message : fallback);

async function put(url: string, uri: string, mime: string, onProgress: (sent: number) => void): Promise<boolean> {
  const task = createUploadTask(url, uri, { httpMethod: "PUT", uploadType: FileSystemUploadType.BINARY_CONTENT, headers: { "content-type": mime, "x-upsert": "true" } }, (p) => onProgress(p.totalBytesSent));
  const res = await task.uploadAsync().catch(() => null);
  return !!res && res.status >= 200 && res.status < 300;
}

export default function AiLipSyncScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const os = Platform.OS;
  const [cfg, setCfg] = useState<LipSyncConfigView | null>(null);
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [video, setVideo] = useState<Video | null>(null);
  const [source, setSource] = useState<"text" | "audio">("text");
  const [text, setText] = useState("");
  const [voiceId, setVoiceId] = useState<string | null>(null);
  const [audio, setAudio] = useState<Audio | null>(null);
  const [quote, setQuote] = useState<LipSyncQuoteAnswer | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<AiJob | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [requestId, setRequestId] = useState<string | null>(null);

  const signedIn = auth.status === "signed-in";
  useEffect(() => {
    if (!signedIn) return;
    const ctl = new AbortController();
    getApi()
      .lipSyncConfig(ctl.signal)
      .then(
        (c) => {
          setCfg(c);
          setVoiceId((v) => v ?? c.config.voices[0]?.id ?? null);
          if (!c.config.textMode.enabled && c.config.audioMode.enabled) setSource("audio");
        },
        (e: unknown) => !ctl.signal.aborted && setCfgError(errText(e, "Lip sync couldn't open. Check your connection and try again.")),
      );
    return () => ctl.abort();
  }, [signedIn]);

  const span = video && cfg ? lipSyncSpan(video.durationMs, cfg.config.video.maximumDurationSeconds, cfg.config.video.minimumDurationSeconds) : null;
  const words = text.trim();
  const speechReady = source === "text" ? words.length >= (cfg?.config.textMode.minimumCharacters ?? 1) : !!audio;
  const ready = !!video && !!span && !span.problem && speechReady;

  // the server's price for this video length and speech, asked again when they change
  useEffect(() => {
    if (!ready || !span) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      getApi()
        .lipSyncQuote({ selectedDurationMs: span.selectedMs, speechSource: source, ...(source === "text" ? { textCharacters: words.length } : {}) }, ctl.signal)
        .then(
          (q) => {
            setQuote(q);
            setQuoteError(null);
          },
          (e: unknown) => !ctl.signal.aborted && setQuoteError(errText(e, "This can't be priced right now.")),
        );
    }, 350);
    return () => (clearTimeout(t), ctl.abort());
  }, [ready, span?.selectedMs, source, words.length]); // eslint-disable-line react-hooks/exhaustive-deps -- the priced facts only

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

  const pickVideo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible, videoMaxDuration: 600 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    setQuote(null);
    setRequestId(null);
    setVideo({ uri: a.uri, name: a.fileName ?? "video.mp4", mime: a.mimeType ?? "video/mp4", size: a.fileSize ?? 0, durationMs: Math.round(a.duration ?? 0), width: a.width, height: a.height });
  };
  const pickAudio = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    setQuote(null);
    setRequestId(null);
    setAudio({ uri: a.uri, name: a.name, mime: a.mimeType ?? "audio/mpeg", size: a.size ?? 0 });
  };

  const generate = async () => {
    if (!video || !span || !quote || !canStartLipSync(os, quote) || busy) return;
    if (!(await ensureAiConsent(router))) return;
    setError(null);
    const rid = requestId ?? randomUUID();
    setRequestId(rid);
    try {
      setBusy("Getting ready…");
      const created = await getApi().createLipSyncJob({
        clientRequestId: rid,
        video: { name: video.name, mimeType: video.mime, size: video.size, durationMs: video.durationMs, width: video.width, height: video.height, hasAudio: null },
        speech: source === "text" ? { source: "text", text: words, voiceId } : { source: "audio", audio: { name: audio!.name, mimeType: audio!.mime, size: audio!.size, durationMs: null } },
      });
      if (created.uploads) {
        setBusy("Uploading…");
        const parts = [{ ticket: created.uploads.video, uri: video.uri, mime: video.mime, size: video.size }];
        if (source === "audio" && audio && created.uploads.audio) parts.push({ ticket: created.uploads.audio, uri: audio.uri, mime: audio.mime, size: audio.size });
        const total = parts.reduce((n, p) => n + p.size, 0) || 1;
        let done = 0;
        for (const p of parts) {
          const ok = await put(p.ticket.uploadUrl, p.uri, p.mime, (sent) => setProgress(Math.min(1, (done + sent) / total)));
          if (!ok) throw new Error("The upload didn't finish. Check your connection and try again — nothing was charged.");
          done += p.size;
        }
      }
      setProgress(null);
      setBusy("Starting…");
      const started = await getApi().startLipSyncJob(created.job.id, quote.quote, span.trim);
      setRequestId(null);
      setStartedAt(Date.now());
      setJob(started.job);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof FrenzsaveError) ? e.message : errText(e, "We couldn't reach the service. Check your connection and try again."));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  if (!signedIn) {
    return (
      <Screen>
        <ScreenHeader title="Lip sync" />
        <Notice>Frenz AI is for members. Sign in to use lip sync.</Notice>
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </Screen>
    );
  }

  const running = !!job && phaseOf(job.status) === "running";
  const unavailable = cfg && !cfg.available ? (cfg.unavailableReason ?? "Lip sync isn't available right now.") : cfg && !cfg.processingAvailable ? (cfg.processingUnavailableReason ?? "Lip sync is paused for a moment.") : null;
  const priceLine = lipSyncPriceLine(quote, os);
  return (
    <Screen>
      <ScreenHeader title="Lip sync" subtitle="Match a video to any voice" />
      <View style={{ gap: theme.spacing.lg }}>
        {lipSyncFreeAvailable(quote) ? <FreeGift kind="lipSync" /> : null}
        {cfgError ? <Notice tone="error">{cfgError}</Notice> : null}
        {unavailable ? <Notice>{unavailable}</Notice> : null}

        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
            <Icon name="videocam-outline" size={26} color={theme.colors.accentInk} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{video ? video.name : "Add a video"}</AppText>
              <AppText variant="caption" tone={span?.problem ? "danger" : "secondary"}>
                {span?.problem ?? (video ? `${Math.round(video.durationMs / 1000)} sec${span?.trim ? ` · the first ${Math.round(span.selectedMs / 1000)} sec are used` : ""}` : "A clear face looking at the camera works best.")}
              </AppText>
            </View>
            <Button size="sm" variant="outline" label={video ? "Change" : "Choose"} onPress={() => void pickVideo()} disabled={!!busy} />
          </View>
        </Card>

        <ChoiceChips<"text" | "audio">
          label="What they say"
          options={[
            ...(cfg?.config.textMode.enabled !== false ? [{ value: "text" as const, label: "Type it" }] : []),
            ...(cfg?.config.audioMode.enabled ? [{ value: "audio" as const, label: "Audio file" }] : []),
          ]}
          value={source}
          onChange={(v) => v && setSource(v)}
        />
        {source === "text" ? (
          <>
            <Card>
              <TextInput
                value={text}
                onChangeText={setText}
                maxLength={cfg?.config.textMode.maximumCharacters ?? 5000}
                multiline
                placeholder="Type what they should say…"
                placeholderTextColor={theme.colors.textSecondary}
                accessibilityLabel="What they should say"
                style={{ minHeight: 100, color: theme.colors.text, fontSize: 16, textAlignVertical: "top" }}
              />
            </Card>
            {cfg?.config.voices.length ? (
              <ChoiceChips label="Voice" options={cfg.config.voices.slice(0, 12).map((v) => ({ value: v.id, label: v.own ? `${v.label} (yours)` : v.label }))} value={voiceId} onChange={(v) => v && setVoiceId(v)} />
            ) : null}
          </>
        ) : (
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
              <Icon name="musical-notes-outline" size={24} color={theme.colors.accentInk} />
              <AppText variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                {audio ? audio.name : "Add an audio file"}
              </AppText>
              <Button size="sm" variant="outline" label={audio ? "Change" : "Choose"} onPress={() => void pickAudio()} disabled={!!busy} />
            </View>
          </Card>
        )}

        {ready && priceLine ? (
          <AppText variant="caption" tone={canStartLipSync(os, quote) ? "secondary" : "danger"} style={{ textAlign: "center" }}>
            {priceLine}
          </AppText>
        ) : null}
        {quoteError ? <Notice tone="error">{quoteError}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {busy ? <ProgressBar value={progress} label={busy} /> : null}
        <Button label={running ? "Syncing…" : "Generate"} icon="mic-outline" loading={!!busy} disabled={!ready || !!unavailable || !canStartLipSync(os, quote) || running} onPress={() => void generate()} />
        <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
          Only use videos and voices you have the right to use. Frenz AI follows the AI Use Policy.
        </AppText>
      </View>
      {job ? <JobCard job={job} /> : null}
    </Screen>
  );
}
