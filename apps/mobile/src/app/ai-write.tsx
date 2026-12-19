/**
 * Frenz AI writing tools — describe a photo, write a caption, translate (/api/ai/media). Free within the daily
 * allowance on every platform, the iPhone included. The photo is read once by the AI provider and not stored by Frenz.
 * Asks before first use (ai-consent.ts); results can be copied or reported, and say they were made by AI.
 */
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Image, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ChoiceChips } from "@/components/forms";
import { AppText, Button, Card, Notice, Screen, ScreenHeader } from "@/components/ui";
import { ensureAiConsent } from "@/features/ai/ai-consent";
import { openSupportEmail } from "@/features/links/leave";
import { reportReplyUrl } from "@/features/ai/assistant-rules";
import { allowanceLine, TEXT_MAX, WRITE_TOOLS, writeError, writeInput, writeTool, type WriteToolId } from "@/features/ai/write-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

export default function AiWriteScreen() {
  const { theme } = useTheme();
  const c = theme.colors;
  const router = useRouter();
  const auth = useAuth();
  const params = useLocalSearchParams<{ tool?: string }>();
  const [toolId, setToolId] = useState<WriteToolId>(writeTool(params.tool).id);
  const tool = writeTool(toolId);
  const [photo, setPhoto] = useState<{ uri: string; base64: string; mime: string | null } | null>(null);
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("English");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [allowance, setAllowance] = useState<string | null>(null);

  if (auth.status !== "signed-in") {
    return (
      <Screen>
        <ScreenHeader title="Frenz AI" />
        <Notice>Frenz AI is for members. Sign in to use the writing tools.</Notice>
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </Screen>
    );
  }

  const pick = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.4, base64: true, allowsEditing: false }).catch(() => null);
    const a = picked && !picked.canceled ? picked.assets[0] : null;
    if (!a?.base64) return;
    setPhoto({ uri: a.uri, base64: a.base64, mime: a.mimeType ?? null });
    setResult(null);
    setError(null);
  };

  const run = async () => {
    const input = writeInput(tool.id, { base64: photo?.base64, mime: photo?.mime, text, language });
    if (!input) {
      setError(tool.needs === "photo" ? (photo ? "That photo is too large. Pick a smaller one." : "Pick a photo first.") : "Type or paste some text first.");
      return;
    }
    if (!(await ensureAiConsent(router))) return;
    setBusy(true);
    setError(null);
    try {
      const out = await getApi().aiWrite(input);
      setResult(out.result);
      setAllowance(allowanceLine(out.credits));
    } catch (e) {
      setError(writeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScreenHeader title="Frenz AI" subtitle="Free writing tools" />
      <ChoiceChips label="Tool" options={WRITE_TOOLS.map((t) => ({ value: t.id, label: t.label }))} value={toolId} onChange={(v) => v && (setToolId(v as WriteToolId), setResult(null), setError(null))} />
      <AppText tone="secondary">{tool.hint}</AppText>

      {tool.needs === "photo" ? (
        <Pressable accessibilityRole="button" accessibilityLabel={photo ? "Change photo" : "Pick a photo"} onPress={() => void pick()} style={{ height: 220, borderRadius: theme.radius.lg, borderWidth: 1.5, borderStyle: photo ? "solid" : "dashed", borderColor: c.border, backgroundColor: c.surface, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
          {photo ? <Image source={{ uri: photo.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <AppText variant="bodyStrong" tone="secondary">Pick a photo</AppText>}
        </Pressable>
      ) : (
        <Card>
          <TextInput value={text} onChangeText={setText} maxLength={TEXT_MAX - 60} multiline placeholder="Text to translate" placeholderTextColor={c.textSecondary} accessibilityLabel="Text to translate" style={{ minHeight: 110, color: c.text, fontSize: 16, textAlignVertical: "top" }} />
          <TextInput value={language} onChangeText={setLanguage} maxLength={40} placeholder="Into which language?" placeholderTextColor={c.textSecondary} accessibilityLabel="Language to translate into" style={{ marginTop: theme.spacing.sm, paddingTop: theme.spacing.sm, borderTopWidth: 1, borderColor: c.border, color: c.text, fontSize: 16 }} />
        </Card>
      )}

      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button label={tool.label} icon="create-outline" loading={busy} onPress={() => void run()} />

      {result ? (
        <Card>
          <View style={{ gap: theme.spacing.sm }}>
            <AppText selectable>{result}</AppText>
            <AppText variant="caption" tone="secondary">
              Made by AI — check it before you use it.{allowance ? ` ${allowance}.` : ""}
            </AppText>
            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <Button label="Copy" variant="outline" size="sm" flex onPress={() => void Clipboard.setStringAsync(result).then(() => Alert.alert("Copied"))} />
              <Button label="Report" variant="outline" size="sm" flex onPress={() => void openSupportEmail(reportReplyUrl(result)).then((ok) => !ok && Alert.alert("Couldn't open email", "Write to support@frenzsave.com."))} />
            </View>
          </View>
        </Card>
      ) : null}
      <AppText variant="caption" tone="secondary">
        {"Your photo or text goes to Anthropic (Claude) to make the result and isn't stored by Frenz. "}
        <AppText variant="caption" style={{ color: c.accentInk }} onPress={() => router.push("/policy/ai-policy")}>
          AI Use Policy
        </AppText>
      </AppText>
    </Screen>
  );
}
