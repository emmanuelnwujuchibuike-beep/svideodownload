import { FrenzsaveError, type AppConfig, type AppMediaPreview } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { requestPermissionsAsync } from "expo-media-library";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Platform, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ProgressBar } from "@/components/ProgressBar";
import { AppText, Button, Card, Icon, Notice, Screen } from "@/components/ui";
import { ItemGrid } from "@/features/scan-rewatch/ItemGrid";
import { checkLink } from "@/features/scan-rewatch/link-check";
import {
  chosenPlan,
  FALLBACK_CONCURRENCY,
  FALLBACK_LINK_LIMIT,
  fillFields,
  itemKey,
  linkLabel,
  linksFromText,
  mapPool,
  START_FIELDS,
} from "@/features/scan-rewatch/multi-links";
import { requestReward } from "@/features/rewards/reward-gate";
import { saveLinkItems } from "@/features/scan-rewatch/save-items";
import { allowanceView, pickItems, type SaveAllowance, type SaveFormat, type SaveProgress } from "@/features/scan-rewatch/save-plan";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

/** One field's link once read: its preview and the items it holds (a carousel's slides, a story's snaps). */
interface ReadLink {
  url: string;
  preview: AppMediaPreview;
  items: SaveFormat[];
}

type Slot = { status: "idle" } | { status: "loading" } | ({ status: "ready" } & ReadLink) | { status: "error"; message: string };

type Run = { status: "idle" } | { status: "saving"; progress: SaveProgress } | { status: "done"; saved: number; message: string | null };

function fullUrl(raw: string): string {
  const t = raw.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
}

/**
 * Scan & Rewatch → Multiple links: several links at once, like the website's Multiple Links. Each link is read
 * (a few at a time, the admin's number), every item of every link is chosen until untoggled, and Save puts them all
 * in Photos one after another through the same path as a single link (save-items.ts) — so History, the Photos id and
 * the free-save count (0359) work exactly as they do there.
 */
export default function MultiSaveScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [allowance, setAllowance] = useState<SaveAllowance>(null);
  const limit = Math.max(1, config?.multiLinks?.sourceLimit ?? FALLBACK_LINK_LIMIT);
  const concurrency = config?.multiLinks?.fetchConcurrency ?? FALLBACK_CONCURRENCY;
  const [fields, setFields] = useState<string[]>(() => Array.from({ length: Math.min(START_FIELDS, FALLBACK_LINK_LIMIT) }, () => ""));
  const [slots, setSlots] = useState<Slot[]>([]);
  const [unpicked, setUnpicked] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [run, setRun] = useState<Run>({ status: "idle" });
  const allow = allowanceView(allowance, Platform.OS === "ios");

  const sessionKey = auth.session?.user.id ?? "anon";
  useEffect(() => {
    let live = true;
    getApi()
      .appConfig()
      .then(
        (c) => {
          if (!live) return;
          setConfig(c);
          setAllowance(c.saves ?? null);
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [sessionKey]);

  const reading = slots.some((s) => s.status === "loading");
  const busy = reading || run.status === "saving";
  const ready: (ReadLink | null)[] = slots.map((s) => (s.status === "ready" ? s : null));
  const plan = chosenPlan(ready, unpicked);
  const chosenCount = plan.reduce((n, p) => n + p.items.length, 0);
  const atLimit = fields.length >= limit;
  const upsell = atLimit && allowance && !allowance.pro ? (config?.multiLinks?.upsellMessage ?? null) : null;

  function setField(i: number, text: string) {
    setFields((f) => f.map((v, j) => (j === i ? text : v)));
    setSlots((s) => s.map((v, j) => (j === i ? { status: "idle" } : v)));
    if (run.status === "done") setRun({ status: "idle" });
  }

  function removeField(i: number) {
    setFields((f) => (f.length > 1 ? f.filter((_, j) => j !== i) : [""]));
    setSlots((s) => s.filter((_, j) => j !== i));
    setUnpicked(new Set());
  }

  async function pasteLinks() {
    try {
      const found = linksFromText(await Clipboard.getStringAsync());
      if (found.length === 0) {
        setNotice("There's no link on your clipboard. Copy one or more links, then try again.");
        return;
      }
      const out = fillFields(fields, found, limit);
      setFields(out.fields);
      setNotice(out.dropped > 0 ? `${out.dropped} more ${out.dropped === 1 ? "link didn't" : "links didn't"} fit — your plan adds up to ${limit} at once.` : null);
    } catch {
      /* clipboard refused — the person can still type or long-press to paste */
    }
  }

  async function readAll() {
    if (!signedIn) {
      router.push("/sign-in");
      return;
    }
    setNotice(null);
    setRun({ status: "idle" });
    setUnpicked(new Set());
    const texts = [...fields];
    setSlots(texts.map((t) => (t.trim() ? { status: "loading" } : { status: "idle" })));
    const put = (i: number, slot: Slot) => setSlots((s) => s.map((v, j) => (j === i ? slot : v)));
    await mapPool(texts, concurrency, async (text, i) => {
      if (!text.trim()) return;
      const check = checkLink(text);
      if (check.kind !== "third-party") {
        put(i, { status: "error", message: check.kind === "frenz-post" ? "That's a Frenz post — open it from Scan & Rewatch to keep it in Saved." : check.kind === "empty" ? "Add a link here." : check.message });
        return;
      }
      const url = fullUrl(text);
      try {
        const preview = await getApi().mediaPreview(url);
        const items = pickItems(preview.formats);
        put(i, items.length > 0 ? { status: "ready", url, preview, items } : { status: "error", message: "No media found at that link." });
      } catch (e) {
        put(i, { status: "error", message: e instanceof FrenzsaveError && e.message ? e.message : "Couldn't read that link. Try again." });
      }
    });
  }

  async function saveAll() {
    if (plan.length === 0) return;
    if (!signedIn) {
      router.push("/sign-in");
      return;
    }
    const permission = await requestPermissionsAsync(true).catch(() => null);
    if (!permission?.granted) {
      setRun({ status: "done", saved: 0, message: "Allow Frenz to add to your Photos in Settings, then try again." });
      return;
    }
    // 0365: one short reward ad for the whole run (a free member; Pro / Business: none) — features/rewards/reward-gate.ts
    const gate = await requestReward(chosenCount, router);
    if (!gate.ok) {
      if ("message" in gate) setRun({ status: "done", saved: 0, message: gate.message });
      return;
    }
    let saved = 0;
    for (const [position, step] of plan.entries()) {
      const out = await saveLinkItems(
        step.source.url,
        step.source.preview,
        step.items,
        (p) => setRun({ status: "saving", progress: { fraction: p.fraction === null ? null : (position + p.fraction) / plan.length, label: linkLabel(position, plan.length, p.label) } }),
        true,
        gate.reward,
      );
      saved += out.saved;
      if (out.failure) {
        if (out.failure.outOfSaves) setAllowance((a) => (a ? { ...a, freeUsed: a.freeLimit } : a));
        setRun({ status: "done", saved, message: saved > 0 ? `${saved} of ${chosenCount} saved to your Photos. ${out.failure.message}` : out.failure.message });
        refreshAllowance();
        return;
      }
    }
    setRun({ status: "done", saved, message: null });
    refreshAllowance();
  }

  function refreshAllowance() {
    getApi()
      .appConfig()
      .then(
        (c) => setAllowance(c.saves ?? null),
        () => undefined,
      );
  }

  if (config && (!config.mediaSaving || config.multiLinks?.enabled === false)) {
    return (
      <Screen edges={[]}>
        <AppText variant="display" accessibilityRole="header">
          Multiple links
        </AppText>
        <Notice>Saving several links at once isn&apos;t available right now.</Notice>
      </Screen>
    );
  }

  return (
    <Screen edges={[]}>
      <View style={{ gap: theme.spacing.sm, paddingTop: theme.spacing.sm }}>
        <AppText variant="display" accessibilityRole="header">
          Multiple links
        </AppText>
        <AppText variant="body" tone="secondary">
          {`Add up to ${limit} links and save everything in them to your Photos at once.`}
        </AppText>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        {fields.map((value, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, minHeight: 52, backgroundColor: theme.colors.surface, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.colors.border, paddingLeft: theme.spacing.lg, paddingRight: 6 }}>
            <AppText variant="caption" tone="secondary">
              {String(i + 1)}
            </AppText>
            <TextInput
              accessibilityLabel={`Link ${i + 1}`}
              placeholder="Paste a link…"
              placeholderTextColor={theme.colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!busy}
              value={value}
              onChangeText={(t) => setField(i, t)}
              style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16, paddingVertical: theme.spacing.sm }}
            />
            {fields.length > 1 || value ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove link ${i + 1}`} disabled={busy} onPress={() => removeField(i)} style={({ pressed }) => ({ width: 40, height: 40, alignItems: "center", justifyContent: "center", opacity: busy ? 0.3 : pressed ? 0.6 : 1 })}>
                <Icon name="close-circle" size={20} color={theme.colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        ))}
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button label="Paste links" icon="clipboard-outline" variant="outline" size="sm" disabled={busy} onPress={() => void pasteLinks()} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Add link" icon="add" variant="outline" size="sm" disabled={busy || atLimit} onPress={() => setFields((f) => [...f, ""])} />
          </View>
        </View>
        {upsell ? <Notice>{upsell}</Notice> : null}
        {notice ? <Notice>{notice}</Notice> : null}
        <Button label={reading ? "Reading links…" : "Get media"} icon="search" disabled={busy || fields.every((f) => !f.trim())} onPress={() => void readAll()} />
      </View>

      {slots.map((slot, i) =>
        slot.status === "loading" ? (
          <ProgressBar key={i} value={null} label={`Reading link ${i + 1}…`} />
        ) : slot.status === "error" ? (
          <Notice key={i} tone="error">{`Link ${i + 1}: ${slot.message}`}</Notice>
        ) : slot.status === "ready" ? (
          <Card key={i}>
            <View style={{ flexDirection: "row", gap: theme.spacing.md, alignItems: "center" }}>
              <View style={{ width: 56, height: 72, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
                {slot.preview.thumbnail ? (
                  <Image source={{ uri: slot.preview.thumbnail }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors />
                ) : (
                  <Icon name="film-outline" size={22} color={theme.colors.accentInk} />
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="caption" tone="secondary">{`Link ${i + 1} · ${slot.preview.platformName}`}</AppText>
                <AppText variant="bodyStrong" numberOfLines={2}>
                  {slot.preview.title || "Untitled"}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {slot.items.length > 1 ? `${slot.items.length} items · ${slot.items.filter((f) => !unpicked.has(itemKey(i, f.formatId))).length} chosen` : slot.items[0]?.label ?? ""}
                </AppText>
              </View>
            </View>
            {slot.items.length > 1 ? (
              <ItemGrid
                items={slot.items}
                unpicked={new Set(slot.items.filter((f) => unpicked.has(itemKey(i, f.formatId))).map((f) => f.formatId))}
                disabled={busy}
                onToggle={(id) =>
                  setUnpicked((u) => {
                    const next = new Set(u);
                    const key = itemKey(i, id);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })
                }
              />
            ) : null}
          </Card>
        ) : null,
      )}

      {plan.length > 0 || run.status !== "idle" ? (
        <View style={{ gap: theme.spacing.sm }}>
          {run.status === "saving" ? (
            <ProgressBar value={run.progress.fraction} label={run.progress.label} />
          ) : run.status === "done" && run.message === null ? (
            <Notice tone="success">{run.saved > 1 ? `All ${run.saved} saved to your Photos.` : "Saved to your Photos."}</Notice>
          ) : run.status === "done" && run.message ? (
            <Notice tone="error">{run.message}</Notice>
          ) : null}
          {run.status !== "saving" ? (
            <Button
              label={chosenCount > 1 ? `Save ${chosenCount} to Photos` : "Save to Photos"}
              icon="download-outline"
              disabled={busy || !allow.canSave || chosenCount === 0}
              onPress={() => void saveAll()}
            />
          ) : null}
          {allow.line ? (
            <AppText variant="caption" tone="secondary">
              {allow.line}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
