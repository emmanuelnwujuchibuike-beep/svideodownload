/**
 * Recording a voice note (website: voice-recorder.tsx): it starts when shown, draws your voice as live bars with a
 * timer, and ends with Send (the note's bars go with it, so it looks the same on the website) or the bin.
 */
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from "expo-audio";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import { Pressable, View, type ViewStyle } from "react-native";

import { GlassButton, GlassSurface } from "@/components/Glass";
import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { clock, VOICE_MAX_MS, VOICE_MIN_MS, waveformFrom } from "./attach-rules";
import { voiceNote, type LocalAttachment } from "./send-files";

const LIVE_BARS = 34;
const TICK_MS = 100;

export function VoiceRecorder({
  onSend,
  onCancel,
  onError,
  maxMs = VOICE_MAX_MS,
  solid = false,
}: {
  onSend(a: LocalAttachment): void;
  onCancel(): void;
  onError(message: string): void;
  /** The longest note: 5 minutes in chat, 3 for a voice comment. */
  maxMs?: number;
  /** Plain surfaces instead of glass (inside the solid comment sheet). */
  solid?: boolean;
}) {
  const { theme } = useTheme();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64000, isMeteringEnabled: true });
  const [levels, setLevels] = useState<number[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const all = useRef<number[]>([]);
  const started = useRef(0);
  const done = useRef(false);

  const finish = async (send: boolean) => {
    if (done.current) return;
    done.current = true;
    const ms = Date.now() - started.current;
    try {
      await recorder.stop();
    } catch {
      /* already stopped */
    }
    // back to playback: while recording, iOS plays sound through the earpiece
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    if (!send) return onCancel();
    if (!recorder.uri || ms < VOICE_MIN_MS) return onError("Hold on a little longer — that voice note was too short.");
    onSend(voiceNote(recorder.uri, ms, waveformFrom(all.current)));
  };
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let live = true;
    (async () => {
      const perm = await requestRecordingPermissionsAsync();
      if (!live) return;
      if (!perm.granted) return onError("Allow microphone access for Frenz in Settings to record a voice note.");
      try {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (!live) return;
        recorder.record();
        started.current = Date.now();
        timer = setInterval(() => {
          const s = recorder.getStatus();
          const level = typeof s.metering === "number" ? s.metering : -45;
          all.current.push(level);
          setLevels((l) => [...l.slice(-(LIVE_BARS - 1)), level]);
          const ms = Date.now() - started.current;
          setElapsed(ms);
          if (ms >= maxMs) void finishRef.current(true);
        }, TICK_MS);
      } catch {
        onError("Voice recording couldn't start on this phone. Try again.");
      }
    })();
    return () => {
      live = false;
      if (timer) clearInterval(timer);
      if (!done.current) {
        done.current = true;
        void recorder.stop().catch(() => undefined);
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
      }
    };
    // runs once: the recorder is made once for this component
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bars = waveformFrom(levels.length ? levels : [-60], LIVE_BARS);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
      {solid ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Delete voice note" onPress={() => void finish(false)} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.fill }}>
          <Icon name="trash-outline" size={20} color={theme.colors.text} />
        </Pressable>
      ) : (
        <GlassButton icon="trash-outline" accessibilityLabel="Delete voice note" size={46} onPress={() => void finish(false)} />
      )}
      <Surface solid={solid} style={{ flex: 1, borderRadius: 23, height: 46, flexDirection: "row", alignItems: "center", paddingHorizontal: theme.spacing.md, gap: 8 }}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: theme.colors.danger }} />
        <AppText variant="bodyStrong" style={{ fontVariant: ["tabular-nums"], minWidth: 40 }}>
          {clock(elapsed)}
        </AppText>
        <View accessibilityLabel="Recording" style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 2, height: 30, overflow: "hidden" }}>
          {bars.map((v, i) => (
            <View key={i} style={{ width: 3, borderRadius: 2, height: Math.max(3, (v / 100) * 28), backgroundColor: theme.colors.accentInk }} />
          ))}
        </View>
      </Surface>
      <Pressable accessibilityRole="button" accessibilityLabel="Send voice note" onPress={() => void finish(true)} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.92 : 1 }] })}>
        <LinearGradient colors={theme.colors.gradientButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" }}>
          <Icon name="arrow-up" size={22} color={theme.colors.onGradient} />
        </LinearGradient>
      </Pressable>
    </View>
  );
}

function Surface({ solid, style, children }: { solid: boolean; style: ViewStyle; children: React.ReactNode }) {
  const { theme } = useTheme();
  return solid ? <View style={[style, { backgroundColor: theme.colors.fill }]}>{children}</View> : <GlassSurface style={style}>{children}</GlassSurface>;
}
