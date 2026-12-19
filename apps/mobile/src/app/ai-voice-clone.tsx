/**
 * Frenz AI · Voice clone — the website's tool (app/(marketing)/ai/voice-cloning) in the app, on the same routes with the
 * app's sign-in: name the voice, add recordings of it, confirm it's their own voice (or they have permission), then
 * Create opens the job, uploads each recording to the server's signed target, and starts it. On iPhone only the
 * month's free voice is made and no price is shown (features/ai/voice-clone-rules.ts; the server enforces it too).
 */
import { FrenzsaveError, type AiJob, type VoiceCloneConfigView, type VoiceCloneView } from "@frenzsave/sdk";
import { randomUUID } from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { createUploadTask, FileSystemUploadType } from "expo-file-system/legacy";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { SwitchRow } from "@/components/forms";
import { ProgressBar } from "@/components/ProgressBar";
import { AppText, Button, Card, Icon, Notice, Screen, ScreenHeader } from "@/components/ui";
import { ensureAiConsent } from "@/features/ai/ai-consent";
import { JobCard } from "@/features/ai/AiJobCard";
import { phaseOf, pollDelay } from "@/features/ai/video-rules";
import { FreeGift } from "@/features/ai/FreeGift";
import { voiceFreeAvailable } from "@/features/ai/free-gift";
import { canClone, CONSENT_LINE, sampleProblem, voiceCloneLine, type Sample } from "@/features/ai/voice-clone-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const NAME_MAX = 60;
const errText = (e: unknown, fallback: string) => (e instanceof FrenzsaveError && e.message && e.code !== "network" && e.code !== "timeout" ? e.message : fallback);

async function put(url: string, uri: string, mime: string, onProgress: (sent: number) => void): Promise<boolean> {
  const task = createUploadTask(url, uri, { httpMethod: "PUT", uploadType: FileSystemUploadType.BINARY_CONTENT, headers: { "content-type": mime, "x-upsert": "true" } }, (p) => onProgress(p.totalBytesSent));
  const res = await task.uploadAsync().catch(() => null);
  return !!res && res.status >= 200 && res.status < 300;
}

export default function AiVoiceCloneScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const os = Platform.OS;
  const [cfg, setCfg] = useState<VoiceCloneConfigView | null>(null);
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [voices, setVoices] = useState<VoiceCloneView[]>([]);
  const [name, setName] = useState("");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<AiJob | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [requestId, setRequestId] = useState<string | null>(null);

  const signedIn = auth.status === "signed-in";
  const load = useCallback((signal?: AbortSignal) => {
    getApi()
      .voiceCloneConfig(signal)
      .then(setCfg, (e: unknown) => !signal?.aborted && setCfgError(errText(e, "Voice clone couldn't open. Check your connection and try again.")));
    getApi()
      .voiceClones(signal)
      .then(setVoices, () => undefined); // the list is a nice-to-have; the tool works without it
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    const ctl = new AbortController();
    load(ctl.signal);
    return () => ctl.abort();
  }, [signedIn, load]);

  // follow a running job until it ends, then refresh the voices and the free allowance
  useEffect(() => {
    if (!job) return;
    if (phaseOf(job.status) !== "running") {
      load();
      return;
    }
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
  }, [job, startedAt, load]);

  const addSamples = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: "audio/*", multiple: true, copyToCacheDirectory: true });
    if (res.canceled) return;
    setRequestId(null);
    setSamples((s) => [...s, ...res.assets.map((a) => ({ uri: a.uri, name: a.name, mime: a.mimeType ?? "audio/mpeg", size: a.size ?? 0 }))]);
  };
  const removeSample = (i: number) => {
    setRequestId(null);
    setSamples((s) => s.filter((_, j) => j !== i));
  };

  const trimmed = name.trim();
  const problem = samples.length ? sampleProblem(samples, cfg) : null;
  const ready = !!cfg && trimmed.length > 0 && samples.length > 0 && !problem && agreed;
  const allowed = canClone(os, cfg);

  const create = async () => {
    if (!cfg || !ready || !allowed || busy) return;
    if (!(await ensureAiConsent(router))) return;
    setError(null);
    const rid = requestId ?? randomUUID();
    setRequestId(rid);
    try {
      setBusy("Getting ready…");
      const created = await getApi().createVoiceCloneJob({ clientRequestId: rid, name: trimmed, samples: samples.map((s) => ({ name: s.name, mimeType: s.mime, size: s.size })) });
      if (created.uploads.length) {
        setBusy("Uploading…");
        const total = samples.reduce((n, s) => n + s.size, 0) || 1;
        let done = 0;
        for (const u of created.uploads) {
          const s = samples[u.index];
          if (!s) continue;
          const ok = await put(u.uploadUrl, s.uri, s.mime, (sent) => setProgress(Math.min(1, (done + sent) / total)));
          if (!ok) throw new Error("The upload didn't finish. Check your connection and try again — nothing was charged.");
          done += s.size;
        }
      }
      setProgress(null);
      setBusy("Starting…");
      const started = await getApi().startVoiceCloneJob(created.job.id, { totalCents: cfg.quote.totalCents, pricingConfigVersion: cfg.quote.pricingConfigVersion });
      setRequestId(null);
      setSamples([]);
      setName("");
      setAgreed(false);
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
        <ScreenHeader title="Voice clone" />
        <Notice>Frenz AI is for members. Sign in to clone a voice.</Notice>
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </Screen>
    );
  }

  const running = !!job && phaseOf(job.status) === "running";
  const line = voiceCloneLine(cfg, os);
  const tips = cfg?.config.samples;
  return (
    <Screen>
      <ScreenHeader title="Voice clone" subtitle="Your own voice for Frenz AI" />
      <View style={{ gap: theme.spacing.lg }}>
        {voiceFreeAvailable(cfg) ? <FreeGift kind="voice" remaining={cfg?.free.remaining} /> : null}
        {cfgError ? <Notice tone="error">{cfgError}</Notice> : null}

        <Card>
          <AppText variant="caption" tone="secondary">
            Voice name
          </AppText>
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={NAME_MAX}
            placeholder="e.g. My voice"
            placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="Voice name"
            style={{ color: theme.colors.text, fontSize: 16, paddingVertical: theme.spacing.sm }}
          />
        </Card>

        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
            <Icon name="mic-outline" size={26} color={theme.colors.accentInk} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">{samples.length ? `${samples.length} recording${samples.length === 1 ? "" : "s"}` : "Add recordings"}</AppText>
              <AppText variant="caption" tone={problem ? "danger" : "secondary"}>
                {problem ?? (tips ? `Clear speech, one speaker, no music. About ${tips.minimumSecondsTotal} seconds in all${tips.formatLabels.length ? ` · ${tips.formatLabels.join(", ")}` : ""}.` : "Clear speech, one speaker, no music.")}
              </AppText>
            </View>
            <Button size="sm" variant="outline" label="Add" onPress={() => void addSamples()} disabled={!!busy} />
          </View>
          {samples.map((s, i) => (
            <View key={`${s.uri}-${i}`} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, marginTop: theme.spacing.sm }}>
              <Icon name="musical-note-outline" size={18} color={theme.colors.textSecondary} />
              <AppText variant="caption" style={{ flex: 1 }} numberOfLines={1}>
                {s.name}
              </AppText>
              <Pressable onPress={() => removeSample(i)} disabled={!!busy} accessibilityRole="button" accessibilityLabel={`Remove ${s.name}`} hitSlop={10}>
                <Icon name="close-circle" size={20} color={theme.colors.textSecondary} />
              </Pressable>
            </View>
          ))}
        </Card>

        <Card>
          <SwitchRow title="I have the right to this voice" detail={CONSENT_LINE} value={agreed} onChange={setAgreed} disabled={!!busy} last />
        </Card>

        {line ? (
          <AppText variant="caption" tone={allowed ? "secondary" : "danger"} style={{ textAlign: "center" }}>
            {line}
          </AppText>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {busy ? <ProgressBar value={progress} label={busy} /> : null}
        <Button label={running ? "Cloning…" : "Create voice"} icon="sparkles-outline" loading={!!busy} disabled={!ready || !allowed || running || !agreed} onPress={() => void create()} />
        <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
          Never clone someone&apos;s voice without their permission. Frenz AI follows the AI Use Policy.
        </AppText>
      </View>
      {job ? <JobCard job={job} /> : null}

      {voices.length ? (
        <View style={{ gap: theme.spacing.sm, marginTop: theme.spacing.lg }}>
          <AppText variant="bodyStrong">Your voices{cfg?.slots.total ? ` · ${cfg.slots.used} of ${cfg.slots.total}` : ""}</AppText>
          {voices.map((v) => (
            <Card key={v.id}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
                <Icon name="person-circle-outline" size={24} color={theme.colors.accentInk} />
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong" numberOfLines={1}>
                    {v.name}
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    {v.status === "ready" ? "Ready — pick it in Lip sync" : v.status === "pending" ? "Being made…" : "Didn't finish"}
                  </AppText>
                </View>
              </View>
            </Card>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}
