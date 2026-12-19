/**
 * New post — the website's Create Post (features/create/post/create-post-screen.tsx) on the phone, on the same
 * draft API (app/api/compose/*): up to 20 photos and videos that start uploading the moment they're picked, a
 * caption with caption ideas, who sees it, a schedule, and the three switches (comments, saving, remix). Fields save
 * to the draft as you type; Post publishes it exactly once (a double tap answers with the same post).
 */
import { POST_AUDIENCES, type PostAudience } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";

import { FormGroup, SwitchRow } from "@/components/forms";
import { AppText, Button, Icon, Notice, Screen, ScreenHeader } from "@/components/ui";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { GlassSurface } from "@/components/Glass";
import { useTheme } from "@/theme/ThemeProvider";

import { PickButtons, ProgressLine } from "./CreateParts";
import { CAPTION_MAX, MAX_ITEMS, mediaProblem, newClientDraftId, scheduleProblem } from "./media-rules";
import { takeHandoff } from "./handoff";
import { MATURE_DETAIL } from "./mature";
import { pickMedia, uploadPostFile, type PickedMedia } from "./upload";

const AUDIENCE_LABEL: Record<PostAudience, string> = {
  public: "Public",
  frenz: "Frenz",
  close_friends: "Close friends",
  subscribers: "Subscribers",
  only_me: "Only me",
};
const TOGGLES = [
  { key: "allowComments", label: "Allow comments" },
  { key: "allowSaving", label: "Allow saving" },
  { key: "allowRemix", label: "Allow remix" },
] as const;

interface Item {
  m: PickedMedia;
  status: "uploading" | "done" | "failed";
  progress: number;
  mediaId: string | null;
  error: string | null;
}

interface Fields {
  caption: string;
  audience: PostAudience;
  scheduledAt: string | null;
  allowComments: boolean;
  allowSaving: boolean;
  allowRemix: boolean;
  mature: boolean;
}

const START: Fields = { caption: "", audience: "public", scheduledAt: null, allowComments: true, allowSaving: true, allowRemix: true, mature: false };

function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message && !/^upload \d+$/.test(e.message) ? e.message : fallback;
}

/** "Today", "Tomorrow", then "Mon 22 Dec": the next 30 days. */
function dayChoices(now = new Date()): { label: string; date: Date }[] {
  return Array.from({ length: 31 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const label = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    return { label, date: d };
  });
}

export function PostComposer() {
  const { theme } = useTheme();
  const router = useRouter();
  const [draftId, setDraftId] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>("Opening your draft…");
  const [items, setItems] = useState<Item[]>([]);
  const [f, setF] = useState<Fields>(START);
  const [error, setError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [ideas, setIdeas] = useState<string[] | null>(null);
  const [ideasBusy, setIdeasBusy] = useState(false);
  const seed = useRef(0);
  const dirty = useRef(false);
  const fieldsRef = useRef(f);

  // one draft per visit to this screen (the website's composer session)
  useEffect(() => {
    let live = true;
    getApi()
      .openDraft(newClientDraftId())
      .then((d) => {
        if (!live) return;
        setDraftId(d.id);
        setOpening(null);
        // a repost from Scan & Rewatch: its file, audience and credit line arrive as soon as the draft is open
        const h = takeHandoff();
        if (!h) return;
        const bad = h.media.kind ? mediaProblem({ kind: h.media.kind, mime: h.media.mime, sizeBytes: h.media.sizeBytes, durationMs: h.media.durationMs }) : "Photos must be JPG, PNG, WebP or HEIC.";
        dirty.current = true;
        setF((s) => ({ ...s, audience: h.audience, caption: s.caption || h.caption }));
        if (bad) return setError(bad);
        const id = h.media.localId;
        const patch = (p: Partial<Item>) => setItems((list) => list.map((it) => (it.m.localId === id ? { ...it, ...p } : it)));
        setItems((list) => [...list, { m: h.media, status: "uploading", progress: 0, mediaId: null, error: null }]);
        uploadPostFile(d.id, h.media, (progress) => patch({ progress }))
          .then((media) => patch({ status: "done", progress: 1, mediaId: media.id }))
          .catch((e: unknown) => patch({ status: "failed", error: errText(e, "The upload stopped.") }));
      })
      .catch((e: unknown) => live && setOpening(errText(e, "Your draft didn't open. Check your connection and try again.")));
    return () => {
      live = false;
    };
  }, []);

  // autosave the fields, 800 ms after the last change, as on the website
  useEffect(() => {
    fieldsRef.current = f;
    if (!draftId || !dirty.current) return;
    const t = setTimeout(() => {
      dirty.current = false;
      void getApi().saveDraftFields(draftId, { ...fieldsRef.current }).catch(() => {
        dirty.current = true;
      });
    }, 800);
    return () => clearTimeout(t);
  }, [f, draftId]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => {
    dirty.current = true;
    setF((s) => ({ ...s, [k]: v }));
  };

  const patchItem = (localId: string, p: Partial<Item>) => setItems((list) => list.map((it) => (it.m.localId === localId ? { ...it, ...p } : it)));

  const startUpload = useCallback(
    (m: PickedMedia) => {
      if (!draftId) return;
      patchItem(m.localId, { status: "uploading", progress: 0, error: null });
      uploadPostFile(draftId, m, (progress) => patchItem(m.localId, { progress }))
        .then((media) => patchItem(m.localId, { status: "done", progress: 1, mediaId: media.id }))
        .catch((e: unknown) => patchItem(m.localId, { status: "failed", error: errText(e, "The upload stopped.") }));
    },
    [draftId],
  );

  const add = async (source: "library" | "camera") => {
    setError(null);
    const room = MAX_ITEMS - items.length;
    if (room <= 0) return setError(`Up to ${MAX_ITEMS} photos and videos in one post.`);
    try {
      const got = await pickMedia({ source, filter: "any", max: room });
      if (!got) return;
      const ok: PickedMedia[] = [];
      for (const m of got.slice(0, room)) {
        const bad = m.kind ? mediaProblem({ kind: m.kind, mime: m.mime, sizeBytes: m.sizeBytes, durationMs: m.durationMs }) : "Photos must be JPG, PNG, WebP or HEIC.";
        if (bad) setError(bad);
        else ok.push(m);
      }
      setItems((list) => [...list, ...ok.map((m) => ({ m, status: "uploading" as const, progress: 0, mediaId: null, error: null }))]);
      ok.forEach(startUpload);
    } catch (e) {
      setError(errText(e, "Your photos couldn't be opened. Try again."));
    }
  };

  const remove = (it: Item) => {
    setItems((list) => list.filter((x) => x.m.localId !== it.m.localId));
    if (it.mediaId) void getApi().removeMedia(it.mediaId).catch(() => undefined);
  };

  const move = (i: number, by: -1 | 1) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x!);
    setItems(next);
    const ids = next.map((n) => n.mediaId);
    if (draftId && ids.every(Boolean)) void getApi().reorderMedia(draftId, ids as string[]).catch(() => undefined);
  };

  const schedule = () => {
    choose("Schedule", [
      { label: "Post now", run: () => set("scheduledAt", null) },
      ...dayChoices().map((d) => ({
        label: d.label,
        run: () =>
          setTimeout(
            () =>
              choose(d.label, Array.from({ length: 24 }, (_, h) => {
                const at = new Date(d.date);
                at.setHours(h, 0, 0, 0);
                return { label: at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), run: () => {
                  const iso = at.toISOString();
                  const bad = scheduleProblem(iso);
                  if (bad) setError(bad);
                  else {
                    setError(null);
                    set("scheduledAt", iso);
                  }
                } };
              })),
            350,
          ),
      })),
    ]);
  };

  const loadIdeas = async () => {
    if (!draftId) return;
    setIdeasBusy(true);
    try {
      const list = await getApi().captionIdeas(draftId, seed.current++);
      setIdeas(list.map((c) => c.text));
    } catch (e) {
      setIdeas([]);
      setError(errText(e, "No ideas right now. Try again."));
    } finally {
      setIdeasBusy(false);
    }
  };

  const uploading = items.filter((i) => i.status === "uploading");
  const failed = items.filter((i) => i.status === "failed");
  const hasContent = items.length > 0 || !!f.caption.trim();
  const overall = items.length ? items.reduce((s, i) => s + i.progress * i.m.sizeBytes, 0) / Math.max(1, items.reduce((s, i) => s + i.m.sizeBytes, 0)) : 0;

  const post = async () => {
    if (!draftId) return;
    setPosting(true);
    setError(null);
    try {
      await getApi().saveDraftFields(draftId, { ...f });
      dirty.current = false;
      const r = await getApi().publishDraft(draftId);
      Alert.alert(r.status === "scheduled" ? "Post scheduled" : r.status === "processing" ? "Posted — your video is still processing" : "Posted");
      if (r.status === "scheduled") router.back();
      else router.replace(`/post/${r.postId}`);
    } catch (e) {
      setError(errText(e, "Couldn't post. Your draft is saved — try again."));
      setPosting(false);
    }
  };

  const close = () => {
    if (!hasContent || !draftId) return router.back();
    choose("Discard this post?", [
      {
        label: "Discard",
        destructive: true,
        run: () => {
          void getApi().discardDraft(draftId).catch(() => undefined);
          router.back();
        },
      },
      { label: "Keep editing", run: () => undefined },
    ]);
  };

  if (opening) {
    return (
      <Screen edges={[]}>
        <ScreenHeader title="New post" />
        {opening === "Opening your draft…" ? <ActivityIndicator color={theme.colors.textSecondary} /> : <Notice tone="error">{opening}</Notice>}
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={[]}>
        <ScreenHeader
          title="New post"
          right={
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} hitSlop={10}>
              <Icon name="close" size={24} />
            </Pressable>
          }
        />

        {items.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm }}>
            {items.map((it, i) => (
              <View key={it.m.localId} style={{ width: 132, height: 165, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill }}>
                {it.m.kind === "video" ? (
                  <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                    <Icon name="videocam" size={30} />
                  </View>
                ) : (
                  <Image source={{ uri: it.m.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                )}
                <Pressable accessibilityRole="button" accessibilityLabel="Remove" onPress={() => remove(it)} style={{ position: "absolute", right: 4, top: 4 }}>
                  <GlassSurface dark interactive style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" }}>
                    <Icon name="close" size={16} color={theme.colors.onMedia} />
                  </GlassSurface>
                </Pressable>
                {items.length > 1 ? (
                  <View style={{ position: "absolute", left: 4, bottom: 4, flexDirection: "row", gap: 4 }}>
                    <Pressable accessibilityRole="button" accessibilityLabel="Move earlier" disabled={i === 0} onPress={() => move(i, -1)} style={{ opacity: i === 0 ? 0.4 : 1 }}>
                      <GlassSurface dark interactive style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" }}>
                        <Icon name="chevron-back" size={16} color={theme.colors.onMedia} />
                      </GlassSurface>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel="Move later" disabled={i === items.length - 1} onPress={() => move(i, 1)} style={{ opacity: i === items.length - 1 ? 0.4 : 1 }}>
                      <GlassSurface dark interactive style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" }}>
                        <Icon name="chevron-forward" size={16} color={theme.colors.onMedia} />
                      </GlassSurface>
                    </Pressable>
                  </View>
                ) : null}
                {it.status !== "done" ? (
                  <Pressable
                    accessibilityRole={it.status === "failed" ? "button" : undefined}
                    accessibilityLabel={it.status === "failed" ? `Upload failed. ${it.error ?? ""} Tap to try again.` : `Uploading ${Math.round(it.progress * 100)}%`}
                    disabled={it.status !== "failed"}
                    onPress={() => startUpload(it.m)}
                    style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingVertical: 4, alignItems: "center", backgroundColor: theme.colors.surface }}
                  >
                    <AppText variant="caption" tone={it.status === "failed" ? "danger" : "secondary"}>
                      {it.status === "failed" ? "Failed · Retry" : `${Math.round(it.progress * 100)}%`}
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
            ))}
            {items.length < MAX_ITEMS ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Add more" onPress={() => void add("library")} style={{ width: 90, height: 165, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.border, alignItems: "center", justifyContent: "center" }}>
                <Icon name="add" size={28} />
              </Pressable>
            ) : null}
          </ScrollView>
        ) : (
          <PickButtons onPick={(s) => void add(s)} />
        )}

        {uploading.length ? <ProgressLine fraction={overall} label={`Uploading ${uploading.length} of ${items.length}…`} /> : null}

        <View style={{ gap: 6 }}>
          <TextInput
            accessibilityLabel="Caption"
            value={f.caption}
            onChangeText={(v) => set("caption", v)}
            maxLength={CAPTION_MAX}
            multiline
            placeholder="Write a caption… use # and @"
            placeholderTextColor={theme.colors.textSecondary}
            style={{ minHeight: 110, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, paddingHorizontal: 14, paddingTop: 12, textAlignVertical: "top", color: theme.colors.text, fontSize: 16 }}
          />
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Pressable accessibilityRole="button" onPress={() => void loadIdeas()} disabled={ideasBusy || !items.some((i) => i.status === "done")} style={{ flexDirection: "row", alignItems: "center", gap: 6, opacity: ideasBusy || !items.some((i) => i.status === "done") ? 0.5 : 1 }}>
              <Icon name="bulb-outline" size={16} color={theme.colors.accentInk} />
              <AppText variant="caption" tone="accent">
                {ideasBusy ? "Thinking…" : "Caption ideas"}
              </AppText>
            </Pressable>
            <AppText variant="caption" tone="secondary">
              {f.caption.length}/{CAPTION_MAX}
            </AppText>
          </View>
          {ideas?.length ? (
            <View style={{ gap: 6 }}>
              {ideas.map((t) => (
                <Pressable key={t} accessibilityRole="button" onPress={() => { set("caption", t.slice(0, CAPTION_MAX)); setIdeas(null); }} style={{ padding: 12, borderRadius: theme.radius.md, backgroundColor: theme.colors.fill }}>
                  <AppText>{t}</AppText>
                </Pressable>
              ))}
            </View>
          ) : ideas && !ideas.length ? (
            <AppText variant="caption" tone="secondary">Add a photo or video first, then try again.</AppText>
          ) : null}
        </View>

        <FormGroup>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Audience: ${AUDIENCE_LABEL[f.audience]}`}
            onPress={() => choose("Who can see this", POST_AUDIENCES.map((a) => ({ label: a === f.audience ? `${AUDIENCE_LABEL[a]} ✓` : AUDIENCE_LABEL[a], run: () => set("audience", a) })))}
            style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}
          >
            <AppText>Audience</AppText>
            <AppText tone="accent">{AUDIENCE_LABEL[f.audience]} ▾</AppText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Schedule"
            onPress={schedule}
            style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}
          >
            <AppText>Schedule</AppText>
            <AppText tone="secondary">{f.scheduledAt ? new Date(f.scheduledAt).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Post now"}</AppText>
          </Pressable>
          {TOGGLES.map((t) => (
            <SwitchRow key={t.key} title={t.label} value={f[t.key]} onChange={(v) => set(t.key, v)} />
          ))}
          <SwitchRow title="Mature content" detail={MATURE_DETAIL} value={f.mature} onChange={(v) => set("mature", v)} last />
        </FormGroup>

        {failed.length ? <Notice tone="error">{`${failed.length === 1 ? "One file" : `${failed.length} files`} didn't upload. Tap Retry on it, or remove it.`}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Button
          label={posting ? "Posting…" : f.scheduledAt ? "Schedule" : "Post"}
          onPress={() => void post()}
          disabled={posting || !hasContent || uploading.length > 0 || failed.length > 0}
        />
      </Screen>
    </KeyboardAvoidingView>
  );
}
