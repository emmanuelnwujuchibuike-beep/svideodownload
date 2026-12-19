/** A Frenz AI job: its progress while it runs, the video once it's ready, or the server's reason it failed. */
import { FrenzsaveError, type AiJob } from "@frenzsave/sdk";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { AppText, Card, Icon } from "@/components/ui";
import { phaseOf, statusText } from "@/features/ai/video-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const errText = (e: unknown, fallback: string) => (e instanceof FrenzsaveError && e.message && e.code !== "network" && e.code !== "timeout" ? e.message : fallback);

export function JobCard({ job }: { job: AiJob }) {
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

