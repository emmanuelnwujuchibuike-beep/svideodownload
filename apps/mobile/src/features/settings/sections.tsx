/**
 * The Settings sections, each the website's own page on the phone, talking to the same routes with the app's
 * Bearer sign-in. A change saves as soon as it's made (the phone's way) and goes back if the server refuses it.
 *   privacy        — features/social/privacy-editor.tsx       → GET/PATCH /api/privacy
 *   notifications  — features/account/notification-settings-editor.tsx → GET/PATCH /api/notification-settings
 *   status         — features/social/presence-status-picker.tsx → /api/presence-status
 *   sessions       — the website's Sessions page               → /api/v1/app/sessions
 *   password       — the website's Security page               → /api/v1/app/security/password(+/code)
 *   data           — features/account/data-controls.tsx        → /api/account/export, /api/account/delete
 *   stories        — features/account/story-settings-panel.tsx → /api/stories/settings, /api/stories/hidden
 *   discovery      — features/account/discovery-settings.tsx   → /api/discovery/settings
 *   ghost          — features/account/ghost-mode.tsx          → /api/privacy + /api/presence-status (lib/privacy/ghost.ts)
 *   messages       — the Messages privacy rows + message/gift notifications → /api/privacy, /api/notification-settings
 */
import {
  FrenzsaveError,
  type AccountSession,
  type DeletionState,
  type DiscoverySettings,
  type MessageNotifyPrefs,
  type NotificationSettings,
  type PresenceStatus,
  type PrivacySettings,
  type StoryHiddenPerson,
  type StorySettings,
} from "@frenzsave/sdk";
import { File, Paths } from "expo-file-system";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, AppState, Platform, Pressable, Share, Switch, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Field, FormGroup, SwitchRow } from "@/components/forms";
import { AppText, Avatar, Button, Icon, Notice, Segmented } from "@/components/ui";
import { PeoplePickerSheet } from "@/features/chat/ChatSheets";
import { useAge } from "@/features/exclusive/age-store";
import { clearFeedCache } from "@/features/feed/feed-cache";
import { MATURE_ABOUT, MATURE_CONFIRM, MATURE_WEB_NOTE, isAgeRequired, matureSwitchInApp } from "@/features/exclusive/exclusive-rules";
import { openExternal } from "@/features/links/leave";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

import { allGhost, GHOST_SIGNALS, ghostSummary, ghostWrites, readGhost, RECIPROCAL_NOTE, type GhostKey, type GhostState } from "./ghost";
import {
  daysUntil,
  DELETION_GRACE_DAYS,
  DISCOVERY_FIELDS,
  hourLabel,
  LOCK_SCREEN,
  MIN_PASSWORD,
  NOTIFICATION_CATEGORIES,
  PRESENCE,
  PRIVACY_GROUPS,
  STORY_AUDIENCE,
  STORY_REPLIES,
  toggledField,
  withKeyword,
  type Choice,
} from "./spec";

function errText(e: unknown, fallback: string): string {
  return e instanceof FrenzsaveError && e.message && e.code !== "network" && e.code !== "timeout" ? e.message : fallback;
}

/** Load once; `reload` refetches. A failed read shows a retry, never made-up defaults. */
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{ nonce: number; data?: T; error?: string } | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    load(ac.signal).then(
      (data) => setState({ nonce, data }),
      (e: unknown) => !ac.signal.aborted && setState({ nonce, error: errText(e, "This didn't load. Check your connection.") }),
    );
    return () => ac.abort();
    // load is a stable module-level call per section
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);
  const current = state?.nonce === nonce ? state : null;
  return { data: current?.data, error: current?.error, loading: !current, reload: () => setNonce((n) => n + 1) };
}

function Loading({ error, onRetry }: { error?: string; onRetry(): void }) {
  const { theme } = useTheme();
  if (!error) return <ActivityIndicator style={{ marginTop: theme.spacing.xl }} color={theme.colors.textSecondary} />;
  return (
    <View style={{ gap: theme.spacing.md }}>
      <Notice tone="error">{error}</Notice>
      <Button label="Try again" variant="outline" onPress={onRetry} />
    </View>
  );
}

/** A row showing the current choice; a tap opens the phone's choice list. */
function ChoiceRow({ title, desc, value, choices, onChange, last }: { title: string; desc?: string; value: string; choices: Choice[]; onChange(v: string): void; last?: boolean }) {
  const { theme } = useTheme();
  const current = choices.find((c) => c.value === value)?.label ?? value;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${current}`}
      onPress={() => choose(title, choices.map((c) => ({ label: c.value === value ? `${c.label} ✓` : c.label, run: () => onChange(c.value) })))}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: theme.colors.border,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <AppText>{title}</AppText>
        {desc ? (
          <AppText variant="caption" tone="secondary">
            {desc}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption" tone="accent">
        {current}
      </AppText>
      <Icon name="chevron-forward" size={16} />
    </Pressable>
  );
}

/* ───────────────────────────── Privacy ───────────────────────────── */

export function PrivacySection() {
  const { theme } = useTheme();
  const { data, error, loading, reload } = useLoad((s) => getApi().privacySettings(s));
  const [local, setLocal] = useState<PrivacySettings | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [word, setWord] = useState("");
  const settings = local ?? data ?? null;

  if (loading || !settings) return <Loading error={error} onRetry={reload} />;

  const save = (patch: PrivacySettings) => {
    const before = settings;
    setLocal({ ...settings, ...patch });
    setMsg(null);
    getApi()
      .savePrivacy(patch)
      .catch((e: unknown) => {
        setLocal(before);
        setMsg(errText(e, "That didn't save. Try again."));
      });
  };
  const words = Array.isArray(settings.muted_comment_keywords) ? (settings.muted_comment_keywords as string[]) : [];

  return (
    <View style={{ gap: theme.spacing.xl }}>
      <AppText variant="caption" tone="secondary">
        You&apos;re always in control — these settings override discovery and recommendations.
      </AppText>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      {PRIVACY_GROUPS.map((g) => (
        <FormGroup key={g.title} title={g.title}>
          {g.rows.map((r, i) =>
            r.kind === "toggle" ? (
              <SwitchRow key={r.key} title={r.title} detail={r.desc} value={settings[r.key] !== false} onChange={(v) => save({ [r.key]: v })} last={i === g.rows.length - 1} />
            ) : (
              <ChoiceRow
                key={r.key}
                title={r.title}
                desc={r.desc}
                value={String(settings[r.key] ?? r.choices[0]!.value)}
                choices={r.choices}
                onChange={(v) => save({ [r.key]: v })}
                last={i === g.rows.length - 1}
              />
            ),
          )}
        </FormGroup>
      ))}
      <FormGroup title="Comment filter" note="Comments containing any of these words are turned away when they're posted. Up to 50 words.">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 }}>
          <TextInput
            accessibilityLabel="Add a filtered word"
            value={word}
            onChangeText={setWord}
            maxLength={40}
            placeholder="Add a word"
            placeholderTextColor={theme.colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => {
              const next = withKeyword(words, word);
              setWord("");
              if (next !== words) save({ muted_comment_keywords: next });
            }}
            style={{ flex: 1, height: 40, color: theme.colors.text, fontSize: 16 }}
          />
          <Button
            label="Add"
            variant="outline"
            onPress={() => {
              const next = withKeyword(words, word);
              setWord("");
              if (next !== words) save({ muted_comment_keywords: next });
            }}
          />
        </View>
        {words.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingBottom: 12 }}>
            {words.map((w) => (
              <Pressable
                key={w}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${w}`}
                onPress={() => save({ muted_comment_keywords: words.filter((x) => x !== w) })}
                style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: theme.radius.pill, backgroundColor: theme.colors.fill }}
              >
                <AppText variant="caption">{w}</AppText>
                <Icon name="close" size={14} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </FormGroup>
    </View>
  );
}

/* ─────────────────────────── Notifications ─────────────────────────── */

function phoneZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** A window saved before zones were stored is in UTC hours: show it on the phone's clock, as the website does. */
function localWindow(s: NotificationSettings): NotificationSettings {
  if (s.quietHoursTz) return s;
  const off = new Date().getTimezoneOffset() / 60;
  const toLocal = (h: number) => Math.round((h - off + 24) % 24);
  return { ...s, quietHoursStartUtc: toLocal(s.quietHoursStartUtc), quietHoursEndUtc: toLocal(s.quietHoursEndUtc) };
}

const HOURS: Choice[] = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: hourLabel(h) }));

export function NotificationsSection() {
  const { theme } = useTheme();
  const { data, error, loading, reload } = useLoad((s) => getApi().notificationSettings(s).then(localWindow));
  const [local, setLocal] = useState<NotificationSettings | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const s = local ?? data ?? null;

  if (loading || !s) return <Loading error={error} onRetry={reload} />;

  const save = (patch: Partial<NotificationSettings>) => {
    const before = s;
    setLocal({ ...s, ...patch } as NotificationSettings);
    setMsg(null);
    getApi()
      .saveNotificationSettings(patch)
      .catch((e: unknown) => {
        setLocal(before);
        setMsg(errText(e, "That didn't save. Try again."));
      });
  };
  const category = (key: string, patch: { enabled?: boolean; push?: boolean }) => {
    const prefs = { ...s.categoryPrefs, [key]: { ...(s.categoryPrefs[key] ?? { enabled: true, push: true }), ...patch } };
    save({ categoryPrefs: prefs });
  };
  // the hours are the phone's own clock; the zone tells the server which clock that is
  const quiet = (patch: Partial<NotificationSettings>) =>
    save({ quietHoursStartUtc: s.quietHoursStartUtc, quietHoursEndUtc: s.quietHoursEndUtc, ...patch, quietHoursTz: phoneZone() ?? s.quietHoursTz });
  const off = !s.masterEnabled;
  const lock = (s.lockScreen as string | undefined) ?? (s.hidePushPreview ? "no_preview" : "full");

  return (
    <View style={{ gap: theme.spacing.xl }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <FormGroup>
        <SwitchRow title="All notifications" detail="Turn everything below off at once" value={s.masterEnabled} onChange={(v) => save({ masterEnabled: v })} />
        <SwitchRow title="Push notifications" detail="Alerts on this phone, even when Frenz is closed" value={s.pushEnabled} onChange={(v) => save({ pushEnabled: v })} disabled={off} />
        <SwitchRow title="In-app notifications" detail="The bell, banners and the Notification Center" value={s.inAppEnabled} onChange={(v) => save({ inAppEnabled: v })} disabled={off} last />
      </FormGroup>

      <FormGroup title="What you hear about" note="Security alerts always arrive.">
        {NOTIFICATION_CATEGORIES.map((c, i) => {
          const pref = s.categoryPrefs[c.key] ?? { enabled: true, push: true };
          return (
            <View key={c.key} style={{ paddingVertical: 10, gap: 6, borderBottomWidth: i === NOTIFICATION_CATEGORIES.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}>
              <AppText>{c.label}</AppText>
              {c.locked ? (
                <AppText variant="caption" tone="secondary">
                  Always on
                </AppText>
              ) : (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {(["enabled", "push"] as const).map((k) => {
                    const on = pref[k];
                    return (
                      <Pressable
                        key={k}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: on, disabled: off }}
                        accessibilityLabel={`${c.label}: ${k === "enabled" ? "Show" : "Push"}`}
                        disabled={off}
                        onPress={() => category(c.key, { [k]: !on })}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 6,
                          borderRadius: theme.radius.pill,
                          backgroundColor: on ? theme.colors.accentSoft : theme.colors.fill,
                          opacity: off ? 0.5 : 1,
                        }}
                      >
                        <AppText variant="caption" tone={on ? "accent" : "secondary"}>
                          {k === "enabled" ? "Show" : "Push"}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </FormGroup>

      <FormGroup title="Quiet hours" note={s.quietHoursEnabled && s.quietHoursTz ? `Your time · ${s.quietHoursTz.replace(/_/g, " ")}` : undefined}>
        <SwitchRow
          title="Quiet hours"
          detail="Hold back push during this window — security alerts still get through"
          value={s.quietHoursEnabled}
          onChange={(v) => quiet({ quietHoursEnabled: v })}
          last={!s.quietHoursEnabled}
        />
        {s.quietHoursEnabled ? (
          <>
            <ChoiceRow title="From" value={String(s.quietHoursStartUtc)} choices={HOURS} onChange={(v) => quiet({ quietHoursStartUtc: Number(v) })} />
            <ChoiceRow title="Until" value={String(s.quietHoursEndUtc)} choices={HOURS} onChange={(v) => quiet({ quietHoursEndUtc: Number(v) })} last />
          </>
        ) : null}
      </FormGroup>

      <FormGroup title="Smart delivery">
        <SwitchRow
          title="Catch me up when a hold ends"
          detail="When Do Not Disturb, a focus mode or quiet hours end, get one push summing up the messages, comments and requests that waited. Likes are never summarised."
          value={s.heldSummaryEnabled === true}
          onChange={(v) => save({ heldSummaryEnabled: v })}
        />
        <SwitchRow
          title="Favourites can reach me in quiet hours"
          detail="Updates from friends you've starred as favourites still push during quiet hours. Never during Do Not Disturb or a focus mode."
          value={s.favoritesBypassQuiet === true}
          onChange={(v) => save({ favoritesBypassQuiet: v })}
        />
        <SwitchRow
          title="Daily digest"
          detail="One daily summary — new followers, comments, friend requests, finished downloads — only sent when there's something to report"
          value={s.digestEnabled}
          onChange={(v) => save({ digestEnabled: v })}
          last
        />
      </FormGroup>

      <View style={{ gap: 8 }}>
        <AppText variant="caption" tone="secondary" style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>
          On the lock screen
        </AppText>
        <Segmented
          label="On the lock screen"
          options={LOCK_SCREEN.map((l) => ({ value: l.value, label: l.label }))}
          value={lock as (typeof LOCK_SCREEN)[number]["value"]}
          onChange={(v) => save({ lockScreen: v })}
        />
        <AppText variant="caption" tone="secondary">
          {LOCK_SCREEN.find((l) => l.value === lock)?.hint}
        </AppText>
      </View>
    </View>
  );
}

/* ─────────────────────────── Online status ─────────────────────────── */

export function StatusSection() {
  const { theme } = useTheme();
  const auth = useAuth();
  const userId = auth.session?.user.id ?? "";
  const { data, error, loading, reload } = useLoad((s) => getApi().myPresence(userId, s));
  const [local, setLocal] = useState<PresenceStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const status = local ?? data ?? null;
  if (loading || !status) return <Loading error={error} onRetry={reload} />;

  const pick = (v: PresenceStatus) => {
    const before = status;
    setLocal(v);
    setMsg(null);
    getApi()
      .setPresence(v)
      .catch((e: unknown) => {
        setLocal(before);
        setMsg(errText(e, "That didn't save. Try again."));
      });
  };

  return (
    <View style={{ gap: theme.spacing.lg }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <FormGroup>
        {PRESENCE.map((p, i) => {
          const on = p.value === status;
          return (
            <Pressable
              key={p.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${p.label}. ${p.hint}`}
              onPress={() => pick(p.value)}
              style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, borderBottomWidth: i === PRESENCE.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <AppText>{p.label}</AppText>
                <AppText variant="caption" tone="secondary">
                  {p.hint}
                </AppText>
              </View>
              {on ? <Icon name="checkmark" size={20} color={theme.colors.brand} /> : null}
            </Pressable>
          );
        })}
      </FormGroup>
    </View>
  );
}

/* ───────────────────────────── Sessions ───────────────────────────── */

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "Active now";
  if (s < 3600) return `Active ${Math.round(s / 60)} min ago`;
  if (s < 86400) return `Active ${Math.round(s / 3600)} h ago`;
  return `Active ${new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

export function SessionsSection() {
  const { theme } = useTheme();
  const load = useCallback((s: AbortSignal) => getApi().sessions(s), []);
  const { data, error, loading, reload } = useLoad(load);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (loading || !data) return <Loading error={error} onRetry={reload} />;

  const others = data.filter((x) => !x.isCurrent);
  const revoke = (x: AccountSession) =>
    Alert.alert("Sign out this device?", x.device.label, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          getApi()
            .revokeSession(x.id)
            .then(() => setMsg({ ok: true, text: `Signed out ${x.device.label}.` }))
            .catch((e: unknown) => setMsg({ ok: false, text: errText(e, "That device wasn't signed out. Try again.") }))
            .finally(() => {
              setBusy(false);
              reload();
            });
        },
      },
    ]);
  const revokeAll = () =>
    Alert.alert("Sign out everywhere else?", "Every other phone, tablet and browser will need to sign in again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out others",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          getApi()
            .revokeOtherSessions()
            .then((r) => setMsg({ ok: true, text: r.revoked === 1 ? "Signed out 1 other device." : `Signed out ${r.revoked} other devices.` }))
            .catch((e: unknown) => setMsg({ ok: false, text: errText(e, "Those devices weren't signed out. Try again.") }))
            .finally(() => {
              setBusy(false);
              reload();
            });
        },
      },
    ]);

  return (
    <View style={{ gap: theme.spacing.lg }}>
      {msg ? <Notice tone={msg.ok ? "success" : "error"}>{msg.text}</Notice> : null}
      <FormGroup title="Where you're signed in">
        {data.map((x, i) => (
          <Pressable
            key={x.id}
            accessibilityRole={x.isCurrent ? undefined : "button"}
            accessibilityLabel={`${x.device.label}${x.isCurrent ? ", this device" : ""}`}
            disabled={x.isCurrent || busy}
            onPress={() => revoke(x)}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: i === data.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}
          >
            <Icon name={/phone|ios|android/i.test(x.device.icon) ? "phone-portrait-outline" : /tablet|ipad/i.test(x.device.icon) ? "tablet-portrait-outline" : "laptop-outline"} size={22} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText>{x.device.label}</AppText>
              <AppText variant="caption" tone={x.isCurrent ? "accent" : "secondary"}>
                {x.isCurrent ? "This device" : ago(x.lastActiveAt)}
              </AppText>
            </View>
            {x.isCurrent ? null : <AppText variant="caption" tone="danger">Sign out</AppText>}
          </Pressable>
        ))}
      </FormGroup>
      {others.length ? <Button label={busy ? "Signing out…" : "Sign out everywhere else"} variant="outline" onPress={revokeAll} disabled={busy} /> : null}
    </View>
  );
}

/* ───────────────────────────── Password ───────────────────────────── */

export function PasswordSection({ onDone }: { onDone(): void }) {
  const { theme } = useTheme();
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const problem = pw.length > 0 && pw.length < MIN_PASSWORD ? `At least ${MIN_PASSWORD} characters.` : again && again !== pw ? "The passwords don't match." : null;
  const ready = pw.length >= MIN_PASSWORD && again === pw && (!needsCode || code.trim().length > 0);

  const sendCode = () => {
    setBusy(true);
    getApi()
      .sendPasswordCode()
      .then(() => {
        setSent(true);
        setMsg({ ok: true, text: "We emailed you a code." });
      })
      .catch((e: unknown) => setMsg({ ok: false, text: errText(e, "The code didn't send. Try again.") }))
      .finally(() => setBusy(false));
  };
  const submit = () => {
    setBusy(true);
    setMsg(null);
    getApi()
      .changePassword(pw, needsCode ? code.trim() : undefined)
      .then(() => {
        Alert.alert("Password changed", "Use your new password next time you sign in.");
        onDone();
      })
      .catch((e: unknown) => {
        const asks = e instanceof FrenzsaveError && (e.details as { needsCode?: boolean } | undefined)?.needsCode === true;
        if (asks && !needsCode) {
          setNeedsCode(true);
          setMsg({ ok: false, text: "You signed in without a password, so we need to check it's you. Send yourself a code." });
        } else setMsg({ ok: false, text: errText(e, "Your password didn't change. Try again.") });
      })
      .finally(() => setBusy(false));
  };

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Field label="New password" value={pw} onChange={setPw} max={128} secure />
      <Field label="Type it again" value={again} onChange={setAgain} max={128} secure hint={problem ?? `At least ${MIN_PASSWORD} characters.`} />
      {needsCode ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Field label="Code from your email" value={code} onChange={setCode} max={12} keyboardType="number-pad" />
          <Button label={sent ? "Send a new code" : "Email me a code"} variant="outline" onPress={sendCode} disabled={busy} />
        </View>
      ) : null}
      {msg ? <Notice tone={msg.ok ? "success" : "error"}>{msg.text}</Notice> : null}
      <Button label={busy ? "Saving…" : "Change password"} onPress={submit} disabled={!ready || busy} />
    </View>
  );
}

/* ───────────────────────── Your data / delete ───────────────────────── */

export function DataSection() {
  const { theme } = useTheme();
  const load = useCallback((s: AbortSignal) => getApi().deletionState(s), []);
  const { data, error, loading, reload } = useLoad<DeletionState>(load);
  const [local, setLocal] = useState<DeletionState | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; reasons?: string[] } | null>(null);
  const state = local ?? data ?? null;

  const exportData = async () => {
    setBusy("export");
    setMsg(null);
    try {
      const json = await getApi().exportData();
      const file = new File(Paths.cache, `frenz-data-${new Date().toISOString().slice(0, 10)}.json`);
      if (!file.exists) file.create();
      await file.write(JSON.stringify(json, null, 2));
      await Share.share({ url: file.uri, title: "Your Frenz data" });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, "Couldn't download your data.") });
    } finally {
      setBusy(null);
    }
  };
  const requestDeletion = () => {
    setBusy("delete");
    setMsg(null);
    getApi()
      .requestDeletion()
      .then((r) => {
        setLocal({ requestedAt: r.requestedAt, purgesAt: r.purgesAt });
        setConfirming(false);
        setConfirmText("");
        setMsg({ ok: true, text: "Account deletion requested." });
      })
      .catch((e: unknown) => {
        const reasons = e instanceof FrenzsaveError ? (e.details as { reasons?: string[] } | undefined)?.reasons : undefined;
        setMsg({ ok: false, text: errText(e, "Couldn't request deletion."), reasons });
      })
      .finally(() => setBusy(null));
  };
  const cancelDeletion = () => {
    setBusy("delete");
    getApi()
      .cancelDeletion()
      .then(() => {
        setLocal({ requestedAt: null, purgesAt: null });
        setMsg({ ok: true, text: "Deletion request cancelled." });
      })
      .catch((e: unknown) => setMsg({ ok: false, text: errText(e, "Couldn't cancel.") }))
      .finally(() => setBusy(null));
  };

  return (
    <View style={{ gap: theme.spacing.xl }}>
      <FormGroup title="Your data" note="A copy of everything your account holds, as a file you can keep.">
        <View style={{ paddingVertical: 12 }}>
          <Button label={busy === "export" ? "Preparing…" : "Download my data"} variant="outline" onPress={() => void exportData()} disabled={busy !== null} />
        </View>
      </FormGroup>

      {msg ? (
        <Notice tone={msg.ok ? "success" : "error"}>
          {msg.text}
          {msg.reasons?.length ? `\n• ${msg.reasons.join("\n• ")}` : ""}
        </Notice>
      ) : null}

      {loading || !state ? (
        <Loading error={error} onRetry={reload} />
      ) : state.requestedAt ? (
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="bodyStrong" tone="danger">
            Account deletion requested
          </AppText>
          <AppText tone="secondary">
            Your account and all its content will be permanently deleted on{" "}
            {state.purgesAt ? new Date(state.purgesAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "the scheduled date"}
            {state.purgesAt ? ` (${daysUntil(state.purgesAt)} days)` : ""}. Cancel any time before then.
          </AppText>
          <Button label={busy === "delete" ? "Cancelling…" : "Cancel deletion"} variant="outline" onPress={cancelDeletion} disabled={busy !== null} />
        </View>
      ) : confirming ? (
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="bodyStrong" tone="danger">
            This can’t be undone after the grace period
          </AppText>
          <AppText tone="secondary">{`Your account and content will be deleted in ${DELETION_GRACE_DAYS} days unless you cancel first. Type delete to confirm.`}</AppText>
          <Field label="Type delete" value={confirmText} onChange={setConfirmText} max={10} keyboardType="url" />
          <Button label={busy === "delete" ? "Requesting…" : "Delete my account"} onPress={requestDeletion} disabled={busy !== null || confirmText.trim().toLowerCase() !== "delete"} />
          <Button label="Keep my account" variant="outline" onPress={() => setConfirming(false)} />
        </View>
      ) : (
        <FormGroup title="Delete account" note={`Permanently remove your account. You get ${DELETION_GRACE_DAYS} days to change your mind.`}>
          <Pressable accessibilityRole="button" onPress={() => setConfirming(true)} style={{ paddingVertical: 14 }}>
            <AppText tone="danger">Delete my account…</AppText>
          </Pressable>
        </FormGroup>
      )}
    </View>
  );
}

/* ─────────────────────────── Message settings ─────────────────────────── */

/**
 * Message settings — everything about chatting in one place: who can reach you and what they see (the Messages
 * rows of Privacy, plus who can message you), and the message, message-request and gift notifications.
 */
export function MessagesSection() {
  const { theme } = useTheme();
  const privacy = useLoad((s) => getApi().privacySettings(s));
  const notify = useLoad((s) => getApi().messageNotifyPrefs(s));
  const [localP, setLocalP] = useState<PrivacySettings | null>(null);
  const [localN, setLocalN] = useState<MessageNotifyPrefs | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const p = localP ?? privacy.data ?? null;
  const n = localN ?? notify.data ?? null;

  if (privacy.loading || !p) return <Loading error={privacy.error} onRetry={privacy.reload} />;

  const rows = [
    ...PRIVACY_GROUPS.flatMap((g) => g.rows).filter((r) => r.key === "messages_policy"),
    ...(PRIVACY_GROUPS.find((g) => g.title === "Messages")?.rows ?? []),
  ];
  const saveP = (patch: PrivacySettings) => {
    const before = p;
    setLocalP({ ...p, ...patch });
    setMsg(null);
    getApi()
      .savePrivacy(patch)
      .catch((e: unknown) => (setLocalP(before), setMsg(errText(e, "That didn't save. Try again."))));
  };
  const saveN = (next: MessageNotifyPrefs, patch: Parameters<ReturnType<typeof getApi>["saveMessageNotifyPref"]>[0]) => {
    if (!n) return;
    const before = n;
    setLocalN(next);
    setMsg(null);
    getApi()
      .saveMessageNotifyPref(patch)
      .catch((e: unknown) => (setLocalN(before), setMsg(errText(e, "That didn't save. Try again."))));
  };

  return (
    <View style={{ gap: theme.spacing.xl }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <FormGroup title="Who can reach you">
        {rows.map((r, i) =>
          r.kind === "toggle" ? (
            <SwitchRow key={r.key} title={r.title} detail={r.desc} value={p[r.key] !== false} onChange={(v) => saveP({ [r.key]: v })} last={i === rows.length - 1} />
          ) : (
            <ChoiceRow key={r.key} title={r.title} desc={r.desc} value={String(p[r.key] ?? r.choices[0]!.value)} choices={r.choices} onChange={(v) => saveP({ [r.key]: v })} last={i === rows.length - 1} />
          ),
        )}
      </FormGroup>
      {n ? (
        <>
          <FormGroup title="Message notifications" note={!n.messageEmail.hasPush && n.messageEmail.on ? "Turn on notifications for Frenz to switch message emails off." : undefined}>
            <SwitchRow
              title="Email me new messages"
              detail={n.messageEmail.on ? "When you're away, we email you new messages." : "Off — you get push notifications only."}
              value={n.messageEmail.on}
              disabled={!n.messageEmail.ready || (n.messageEmail.on && !n.messageEmail.hasPush)}
              onChange={(v) => saveN({ ...n, messageEmail: { ...n.messageEmail, on: v } }, { messageEmail: v })}
            />
            <SwitchRow title="Message requests · push" detail="Someone new wants to message you" value={n.messageRequest.push} onChange={(v) => saveN({ ...n, messageRequest: { ...n.messageRequest, push: v } }, { messageRequestPush: v })} />
            <SwitchRow title="Message requests · email" value={n.messageRequest.email} onChange={(v) => saveN({ ...n, messageRequest: { ...n.messageRequest, email: v } }, { messageRequestEmail: v })} last />
          </FormGroup>
          <FormGroup title="Gifts">
            <SwitchRow title="Gifts · push" detail="Someone sent you a gift" value={n.giftNotify.push} onChange={(v) => saveN({ ...n, giftNotify: { ...n.giftNotify, push: v } }, { giftPush: v })} />
            <SwitchRow title="Gifts · email" value={n.giftNotify.email} onChange={(v) => saveN({ ...n, giftNotify: { ...n.giftNotify, email: v } }, { giftEmail: v })} last />
          </FormGroup>
        </>
      ) : notify.error ? (
        <Notice tone="error">{notify.error}</Notice>
      ) : null}
    </View>
  );
}

/* ───────────────────────────── Stories ───────────────────────────── */

/** A list of choices with a check on the one in force. */
function RadioList<T extends string>({ options, value, onPick }: { options: { value: T; label: string; hint: string }[]; value: T; onPick(v: T): void }) {
  const { theme } = useTheme();
  return (
    <>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${o.label}. ${o.hint}`}
            onPress={() => !on && onPick(o.value)}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: i === options.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <AppText>{o.label}</AppText>
              <AppText variant="caption" tone="secondary">
                {o.hint}
              </AppText>
            </View>
            {on ? <Icon name="checkmark" size={20} color={theme.colors.brand} /> : null}
          </Pressable>
        );
      })}
    </>
  );
}

export function StoriesSection() {
  const { theme } = useTheme();
  const { data, error, loading, reload } = useLoad((s) => Promise.all([getApi().storySettings(s), getApi().storyHidden(s)]));
  const [local, setLocal] = useState<StorySettings | null>(null);
  const [hidden, setHidden] = useState<StoryHiddenPerson[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const settings = local ?? data?.[0] ?? null;
  const people = hidden ?? data?.[1] ?? [];
  if (loading || !settings) return <Loading error={error} onRetry={reload} />;

  const save = (patch: Partial<StorySettings>) => {
    const before = settings;
    setLocal({ ...settings, ...patch });
    setMsg(null);
    getApi()
      .saveStorySettings(patch)
      .then(setLocal, (e: unknown) => {
        setLocal(before);
        setMsg(errText(e, "That didn't save. Try again."));
      });
  };

  const show = (p: StoryHiddenPerson) => {
    const before = people;
    setHidden(people.filter((x) => x.id !== p.id));
    getApi()
      .showStoriesTo(p.id)
      .catch((e: unknown) => {
        setHidden(before);
        setMsg(errText(e, "That didn't save. Try again."));
      });
  };

  return (
    <View style={{ gap: theme.spacing.xl }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <FormGroup title="Who sees new stories" note="You can still change any one story when you post it.">
        <RadioList options={STORY_AUDIENCE} value={settings.defaultAudience} onPick={(v) => save({ defaultAudience: v })} />
      </FormGroup>
      <FormGroup title="Replies and reactions">
        <RadioList options={STORY_REPLIES} value={settings.replies} onPick={(v) => save({ replies: v })} />
      </FormGroup>
      <FormGroup title="Sharing">
        <SwitchRow title="Allow resharing" detail="New stories can be added to other people's stories or sent in a chat." value={settings.allowReshare} onChange={(v) => save({ allowReshare: v })} last />
      </FormGroup>
      <FormGroup title="Hide story from" note="They won't see your stories or know they're hidden. Your posts and profile aren't affected.">
        {people.map((p) => (
          <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
            <Avatar uri={p.avatarUrl} size={40} ring={false} label={`${p.displayName}'s photo`} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong" numberOfLines={1}>
                {p.displayName}
              </AppText>
              <AppText variant="caption" tone="secondary">
                @{p.handle}
              </AppText>
            </View>
            <Button label="Show" variant="outline" onPress={() => show(p)} accessibilityHint={`Shows your stories to @${p.handle} again`} />
          </View>
        ))}
        <Pressable accessibilityRole="button" onPress={() => setPicking(true)} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12 }}>
          <Icon name="person-add-outline" size={20} color={theme.colors.brand} />
          <AppText tone="accent" variant="bodyStrong">
            Hide from people
          </AppText>
        </Pressable>
      </FormGroup>
      <PeoplePickerSheet
        visible={picking}
        title="Hide story from"
        multi
        exclude={people.map((p) => p.id)}
        confirmLabel="Hide"
        onClose={() => setPicking(false)}
        onDone={async (picked) => {
          setPicking(false);
          const results = await Promise.allSettled(picked.map((p) => getApi().hideStoriesFrom(p.id)));
          if (results.some((r) => r.status === "rejected")) setMsg("Some people couldn't be added. Try again.");
          getApi()
            .storyHidden()
            .then(setHidden, () => undefined);
        }}
      />
    </View>
  );
}

/* ───────────────────────────── Discovery ───────────────────────────── */

export function DiscoverySection() {
  const { theme } = useTheme();
  const { data, error, loading, reload } = useLoad((s) => getApi().discoverySettings(s));
  const [local, setLocal] = useState<DiscoverySettings | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const settings = local ?? data ?? null;
  if (loading || !settings) return <Loading error={error} onRetry={reload} />;

  const save = (patch: Partial<DiscoverySettings>) => {
    const before = settings;
    setLocal({ ...settings, ...patch });
    setMsg(null);
    getApi()
      .saveDiscovery(patch)
      .catch((e: unknown) => {
        setLocal(before);
        setMsg(errText(e, "That didn't save. Try again."));
      });
  };
  const off = !settings.discoverable;
  const fieldRows = (rows: typeof DISCOVERY_FIELDS) =>
    rows.map((f, i) => (
      <SwitchRow key={f.key} title={f.label} detail={f.hint} value={settings.fields.includes(f.key)} disabled={off} onChange={(v) => save({ fields: toggledField(settings.fields, f.key, v) })} last={i === rows.length - 1} />
    ));

  return (
    <View style={{ gap: theme.spacing.xl }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <FormGroup>
        <SwitchRow title="Let people find me" detail="When this is off, only someone who already knows your exact @username can find you." value={settings.discoverable} onChange={(v) => save({ discoverable: v })} last />
      </FormGroup>
      <FormGroup title="What you can be found by" note="Your username and name always work — that's how people reach a profile they already know.">
        {fieldRows(DISCOVERY_FIELDS.filter((f) => !f.location))}
      </FormGroup>
      <FormGroup title="Location" note="Off by default. Being findable by where you are only happens if you ask for it.">
        {fieldRows(DISCOVERY_FIELDS.filter((f) => f.location))}
      </FormGroup>
      <FormGroup>
        <SwitchRow title="List me in the public directory" detail="Appear in the browsable directory for your category. Off by default." value={settings.directoryListed} disabled={off} onChange={(v) => save({ directoryListed: v })} last />
      </FormGroup>
    </View>
  );
}

/* ───────────────────────────── Mature content ───────────────────────────── */

/*
  "Show mature content" (website features/account/discovery-controls.tsx → /api/home-preferences sensitiveContent).
  Off by default and 18+ only. Mature = non-sexual nudity, suggestive, violent or strong language; never sexually
  explicit. While it's off, mature posts come back fully covered (lib/social/mature.ts) and the cover leads here.
  Turning it on asks first (MATURE_CONFIRM). On iPhone the switch lives on the website (owner, 2026-12-19): the app
  opens frenzsave.com and reads the setting again on return.
*/
export function MatureSection() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const age = useAge(auth.status === "signed-in" ? (auth.session?.user.id ?? null) : null);
  const { data, error, loading, reload } = useLoad((s) => getApi().matureContent(s));
  const [local, setLocal] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const inApp = matureSwitchInApp(Platform.OS);

  // iPhone: the switch is on the website — read it again when the person comes back to the app
  useEffect(() => {
    if (inApp) return;
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        setLocal(null);
        clearFeedCache();
        reload();
      }
    });
    return () => sub.remove();
  }, [inApp, reload]);

  const on = local ?? data ?? null;
  if (loading || on === null) return <Loading error={error} onRetry={reload} />;
  const adult = age?.status === "adult";

  const commit = (next: boolean) => {
    setLocal(next);
    setMsg(null);
    getApi()
      .setMatureContent(next)
      .then(() => clearFeedCache())
      .catch((e: unknown) => {
        setLocal(!next);
        if (isAgeRequired(e)) router.push("/age");
        else setMsg(errText(e, "That didn't save. Try again."));
      });
  };

  const save = (next: boolean) => {
    if (!next) return commit(false);
    if (!adult) return router.push("/age");
    Alert.alert(MATURE_CONFIRM.title, MATURE_CONFIRM.body, [
      { text: "Cancel", style: "cancel" },
      { text: "Turn on", onPress: () => commit(true) },
    ]);
  };

  return (
    <View style={{ gap: theme.spacing.xl }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      {inApp ? (
        <FormGroup note={MATURE_ABOUT}>
          <SwitchRow title="Show mature content" detail="18+ only. Off by default." value={on} onChange={save} last />
        </FormGroup>
      ) : (
        <FormGroup note={MATURE_ABOUT}>
          <View style={{ padding: theme.spacing.lg, gap: theme.spacing.md }}>
            <AppText variant="bodyStrong">{on ? "Mature content is on" : "Mature content is off"}</AppText>
            <AppText variant="caption" tone="secondary">
              {MATURE_WEB_NOTE}
            </AppText>
            <Button
              label={on ? "Change on frenzsave.com" : "Turn on at frenzsave.com"}
              variant="outline"
              onPress={() => void openExternal(`${env.apiBaseUrl}/account/personalization`, { why: "Mature content is set on the website." })}
            />
          </View>
        </FormGroup>
      )}
    </View>
  );
}

/* ───────────────────────────── Ghost Mode ───────────────────────────── */

export function GhostSection() {
  const { theme } = useTheme();
  const auth = useAuth();
  const userId = auth.session?.user.id ?? "";
  const { data, error, loading, reload } = useLoad((s) => Promise.all([getApi().privacySettings(s), getApi().myPresence(userId, s)]));
  const [local, setLocal] = useState<GhostState | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const state = local ?? (data ? readGhost(data[0], data[1]) : null);
  if (loading || !state) return <Loading error={error} onRetry={reload} />;

  /** Two stores, two requests: each one that fails puts back only its own signals. */
  const apply = (target: Partial<GhostState>) => {
    const before = state;
    const w = ghostWrites(target, state);
    setLocal({ ...state, ...target });
    setMsg(null);
    const undo = (keys: GhostKey[]) => (e: unknown) => {
      setLocal((now) => ({ ...(now ?? before), ...Object.fromEntries(keys.map((k) => [k, before[k]])) }) as GhostState);
      setMsg(errText(e, "That didn't save. Try again."));
    };
    if (Object.keys(w.privacy).length) {
      getApi()
        .savePrivacy(w.privacy)
        .catch(undo(GHOST_SIGNALS.filter((s) => s.key !== "online_status").map((s) => s.key)));
    }
    if (w.presence) {
      getApi()
        .setPresence(w.presence)
        .catch(undo(["online_status"]));
    }
  };
  const all = GHOST_SIGNALS.every((s) => state[s.key]);

  return (
    <View style={{ gap: theme.spacing.xl }}>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: theme.spacing.lg, borderRadius: theme.radius.lg, backgroundColor: all ? theme.colors.accentSoft : theme.colors.surface }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: all ? theme.colors.background : theme.colors.fill }}>
          <Icon name="eye-off" size={22} color={all ? theme.colors.accentInk : theme.colors.textSecondary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong">Ghost Mode</AppText>
          <AppText variant="caption" tone="secondary">
            {ghostSummary(state)}
          </AppText>
        </View>
        <Switch accessibilityLabel="Ghost Mode" value={all} onValueChange={(v) => apply(allGhost(v))} trackColor={{ true: theme.colors.brand, false: theme.colors.fill }} />
      </View>
      <FormGroup note={RECIPROCAL_NOTE}>
        {GHOST_SIGNALS.map((s, i) => (
          <SwitchRow key={s.key} title={s.label} detail={s.hint} value={state[s.key]} onChange={(v) => apply({ [s.key]: v })} last={i === GHOST_SIGNALS.length - 1} />
        ))}
      </FormGroup>
    </View>
  );
}
