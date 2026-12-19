/**
 * The sections of your profile hub, drawn natively from GET /api/v1/app/profile/hub/[key] — the website's own cards
 * (features/profile/*-card.tsx), every number the server's. Colours come from the theme, except a rank's two
 * emblem colours, which the server sends (lib/social/reputation.ts REPUTATION_RANKS) exactly as the website draws them.
 */
import { PROFILE_MOODS, type HubAchievement, type HubHealth, type HubReputation, type HubSection, type TimeCapsuleItem } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Pressable, View } from "react-native";

import { ChoiceChips, Field } from "@/components/forms";
import { ProgressBar } from "@/components/ProgressBar";
import { AppText, Avatar, Button, Card, Icon, Notice, type IconName } from "@/components/ui";
import { getApi } from "@/lib/api";
import { compactCount, relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { CAPSULE_WHEN, capsuleUnlockAt, opensIn, type CapsuleWhen } from "./hub-meta";

const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function Empty({ icon, text }: { icon: IconName; text: string }) {
  const { theme } = useTheme();
  return (
    <Card style={{ alignItems: "center", gap: 10, paddingVertical: theme.spacing.xl }}>
      <Icon name={icon} size={28} color={theme.colors.textSecondary} />
      <AppText tone="secondary" style={{ textAlign: "center" }}>
        {text}
      </AppText>
    </Card>
  );
}

function Heading({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <AppText variant="heading">{title}</AppText>
      {sub ? (
        <AppText variant="caption" tone="secondary">
          {sub}
        </AppText>
      ) : null}
    </View>
  );
}

/* ── Reputation: your rank, the ladder of ten, and how to rank up ── */

function Emblem({ from, to, size }: { from: string; to: string; size: number }) {
  const { theme } = useTheme();
  return (
    <LinearGradient colors={[from, to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }}>
      <Icon name="shield-checkmark" size={Math.round(size * 0.5)} color={theme.colors.onGradient} />
    </LinearGradient>
  );
}

export function ReputationView({ data }: { data: HubReputation }) {
  const { theme } = useTheme();
  const { reputation: r, ranks, ways } = data;
  const at = ranks.findIndex((k) => k.key === r.rank.key);
  return (
    <View style={{ gap: theme.spacing.xl }}>
      <Card style={{ gap: theme.spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
          <Emblem from={r.rank.from} to={r.rank.to} size={72} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="title">{r.rank.name}</AppText>
            <AppText tone="secondary">{r.score.toLocaleString("en-US")} points</AppText>
            <AppText variant="caption" tone="secondary">
              {r.nextRank ? `${r.toNext.toLocaleString("en-US")} points to ${r.nextRank.name}` : "Legacy — the highest rank"}
            </AppText>
          </View>
        </View>
        {r.nextRank ? <ProgressBar value={r.progress} label={`Progress to ${r.nextRank.name}`} /> : null}
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <AppText variant="caption" tone="secondary">
              Trust Index
            </AppText>
            <AppText variant="caption" tone="secondary">
              {r.trustIndex}/100
            </AppText>
          </View>
          <ProgressBar value={r.trustIndex / 100} label="Trust Index" />
          <AppText variant="caption" tone="secondary">
            Trust grows with account age, verification and steady activity. It can&apos;t be bought.
          </AppText>
        </View>
      </Card>

      <View style={{ gap: theme.spacing.sm }}>
        <Heading title="How to rank up" sub="Points come only from real activity — the same formula as the website." />
        <Card padded={false}>
          {ways.map((w, i) => (
            <View key={w.key} style={{ flexDirection: "row", gap: theme.spacing.md, paddingVertical: 13, borderBottomWidth: i === ways.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
                <AppText variant="caption" tone="accent" style={{ fontWeight: "700" }}>
                  {i + 1}
                </AppText>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="bodyStrong">{w.title}</AppText>
                <AppText variant="caption" tone="secondary">
                  {w.detail}
                </AppText>
              </View>
              {w.max ? (
                <AppText variant="caption" tone="accent" style={{ fontWeight: "700" }}>
                  up to {w.max}
                </AppText>
              ) : null}
            </View>
          ))}
        </Card>
        <AppText variant="caption" tone="secondary">
          Engagement and views count on a log scale, so steady posting beats one viral hit. Followers alone don&apos;t add points.
        </AppText>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <Heading title="All ranks" sub={`You're rank ${at + 1} of ${ranks.length}.`} />
        <Card padded={false}>
          {ranks.map((k, i) => {
            const mine = i === at;
            const reached = i <= at;
            return (
              <View
                key={k.key}
                accessibilityLabel={`${k.name}, from ${k.min} points${mine ? ", your rank" : reached ? ", reached" : ""}`}
                style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 11, borderBottomWidth: i === ranks.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border, opacity: reached ? 1 : 0.6 }}
              >
                <Emblem from={k.from} to={k.to} size={34} />
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong">{k.name}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {k.min === 0 ? "Where everyone starts" : `From ${k.min.toLocaleString("en-US")} points`}
                  </AppText>
                </View>
                {mine ? (
                  <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft }}>
                    <AppText variant="caption" tone="accent" style={{ fontWeight: "700" }}>
                      You
                    </AppText>
                  </View>
                ) : reached ? (
                  <Icon name="checkmark-circle" size={20} color={theme.colors.accentInk} />
                ) : (
                  <Icon name="lock-closed-outline" size={18} color={theme.colors.textSecondary} />
                )}
              </View>
            );
          })}
        </Card>
      </View>
    </View>
  );
}

/* ── Achievements ── */

export function AchievementsView({ items }: { items: HubAchievement[] }) {
  const { theme } = useTheme();
  if (!items.length) return <Empty icon="ribbon-outline" text="No achievements to show yet." />;
  const earned = items.filter((a) => a.earned).length;
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText tone="secondary">
        {earned} of {items.length} earned
      </AppText>
      <Card padded={false}>
        {items.map((a, i) => (
          <View key={a.id} style={{ flexDirection: "row", gap: theme.spacing.md, paddingVertical: 13, borderBottomWidth: i === items.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: a.earned ? theme.colors.accentSoft : theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
              <Icon name={a.earned ? "trophy" : "lock-closed-outline"} size={20} color={a.earned ? theme.colors.accentInk : theme.colors.textSecondary} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
                  {a.title}
                </AppText>
                <AppText variant="caption" tone="secondary" style={{ textTransform: "capitalize" }}>
                  {a.rarity}
                </AppText>
              </View>
              <AppText variant="caption" tone="secondary">
                {a.description}
              </AppText>
              {a.earned ? null : (
                <View style={{ gap: 4 }}>
                  <ProgressBar value={a.progress} label={`${a.title} progress`} />
                  <AppText variant="caption" tone="secondary">
                    {compactCount(a.value)} / {compactCount(a.target)}
                  </AppText>
                </View>
              )}
            </View>
          </View>
        ))}
      </Card>
    </View>
  );
}

/* ── Profile health ── */

const BAND: Record<NonNullable<HubHealth["health"]>["band"], string> = { critical: "Needs attention", "needs-work": "Needs work", good: "Good", strong: "Strong", excellent: "Excellent" };

export function HealthView({ health }: { health: HubHealth["health"] }) {
  const { theme } = useTheme();
  if (!health) return <Notice tone="error">Your profile health couldn&apos;t be worked out right now. Try again later.</Notice>;
  return (
    <View style={{ gap: theme.spacing.xl }}>
      <Card style={{ gap: theme.spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <AppText variant="display">{health.score}</AppText>
          <AppText tone="secondary">/ 100 · {BAND[health.band]}</AppText>
        </View>
        <ProgressBar value={health.score / 100} label="Profile health" />
      </Card>
      <View style={{ gap: theme.spacing.sm }}>
        <Heading title="Breakdown" />
        <Card style={{ gap: theme.spacing.md }}>
          {health.pillars.map((p) => (
            <View key={p.key} style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <AppText variant="bodyStrong">{p.label}</AppText>
                <AppText variant="caption" tone="secondary">
                  {p.score}/100
                </AppText>
              </View>
              <ProgressBar value={p.score / 100} label={p.label} />
              <AppText variant="caption" tone="secondary">
                {p.blurb}
              </AppText>
            </View>
          ))}
        </Card>
      </View>
      {health.recommendations.length ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Heading title="What to improve" />
          <Card padded={false}>
            {health.recommendations.map((r, i) => (
              <View key={r.id} style={{ flexDirection: "row", gap: theme.spacing.md, paddingVertical: 13, borderBottomWidth: i === health.recommendations.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}>
                <Icon name="arrow-up-circle-outline" size={22} color={theme.colors.accentInk} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="bodyStrong">{r.title}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {r.detail}
                  </AppText>
                </View>
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      {health.strengths.length ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Heading title="Already in good shape" />
          <Card style={{ gap: 8 }}>
            {health.strengths.map((s) => (
              <View key={s} style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Icon name="checkmark-circle" size={18} color={theme.colors.accentInk} />
                <AppText style={{ flex: 1 }}>{s}</AppText>
              </View>
            ))}
          </Card>
        </View>
      ) : null}
    </View>
  );
}

/* ── Analytics ── */

export function AnalyticsView({ data }: { data: Extract<HubSection, { key: "analytics" }> }) {
  const { theme } = useTheme();
  const router = useRouter();
  const tiles: { label: string; value: number; icon: IconName }[] = [
    { label: "Views", value: data.data.views, icon: "eye-outline" },
    { label: "Likes", value: data.data.likes, icon: "heart-outline" },
    { label: "Comments", value: data.data.comments, icon: "chatbubble-outline" },
    { label: "Shares", value: data.data.shares, icon: "arrow-redo-outline" },
    { label: "Saves", value: data.data.saves, icon: "bookmark-outline" },
  ];
  const top = data.topContent;
  return (
    <View style={{ gap: theme.spacing.xl }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {tiles.map((t) => (
          <Card key={t.label} style={{ width: "31%", gap: 6, padding: theme.spacing.md }}>
            <Icon name={t.icon} size={18} color={theme.colors.accentInk} />
            <AppText variant="title">{compactCount(t.value)}</AppText>
            <AppText variant="caption" tone="secondary">
              {t.label}
            </AppText>
          </Card>
        ))}
      </View>
      {top ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Heading title="Your top post" />
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${top.title ?? "your top post"}`} onPress={() => router.push(`/post/${top.id}`)}>
            <Card style={{ flexDirection: "row", gap: theme.spacing.md, alignItems: "center" }}>
              {top.thumbnailUrl ? <Image source={{ uri: top.thumbnailUrl }} style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: theme.colors.fill }} /> : null}
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="bodyStrong" numberOfLines={2}>
                  {top.title || "Untitled post"}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {compactCount(top.views)} views · {compactCount(top.likes)} likes
                </AppText>
              </View>
              <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
            </Card>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/* ── Life journey ── */

const JOURNEY_ICON: Record<string, IconName> = { flag: "flag-outline", file: "document-text-outline", layers: "layers-outline", users: "people-outline", shield: "shield-checkmark-outline", trophy: "trophy-outline" };

export function JourneyView({ entries }: { entries: Extract<HubSection, { key: "journey" }>["entries"] }) {
  const { theme } = useTheme();
  if (!entries.length) return <Empty icon="flag-outline" text="Your milestones show here as you use Frenz." />;
  return (
    <Card style={{ gap: 0 }}>
      {entries.map((e, i) => (
        <View key={e.key} style={{ flexDirection: "row", gap: theme.spacing.md }}>
          <View style={{ alignItems: "center" }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name={JOURNEY_ICON[e.iconKey] ?? "ellipse-outline"} size={17} color={theme.colors.accentInk} />
            </View>
            {i < entries.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 16, backgroundColor: theme.colors.border }} /> : null}
          </View>
          <View style={{ flex: 1, gap: 2, paddingBottom: theme.spacing.lg }}>
            <AppText variant="bodyStrong">{e.title}</AppText>
            {e.sub ? (
              <AppText variant="caption" tone="secondary">
                {e.sub}
              </AppText>
            ) : null}
            {e.date ? (
              <AppText variant="caption" tone="secondary">
                {new Date(e.date).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
              </AppText>
            ) : null}
          </View>
        </View>
      ))}
    </Card>
  );
}

/* ── Top friends ── */

export function FriendsView({ friends }: { friends: Extract<HubSection, { key: "friends" }>["friends"] }) {
  const { theme } = useTheme();
  if (!friends.length) return <Empty icon="people-outline" text="Your closest friends show here once you've added some." />;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.md }}>
      {friends.map((f) => (
        <View key={f.handle} style={{ width: "22%", alignItems: "center", gap: 6 }}>
          <Avatar uri={f.avatarUrl} handle={f.handle} size={64} label={`${f.name}'s photo`} />
          <AppText variant="caption" numberOfLines={1}>
            {f.name}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/* ── Recent activity ── */

export function ActivityView({ rows }: { rows: Extract<HubSection, { key: "activity" }>["rows"] }) {
  const { theme } = useTheme();
  if (!rows.length) return <Empty icon="notifications-outline" text="Nothing has happened yet. Likes, follows and comments show here." />;
  return (
    <Card padded={false}>
      {rows.map((r, i) => (
        <View key={r.id} style={{ flexDirection: "row", gap: theme.spacing.md, paddingVertical: 13, borderBottomWidth: i === rows.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}>
          <Icon name="notifications-outline" size={20} color={theme.colors.accentInk} />
          <AppText style={{ flex: 1 }}>{r.text}</AppText>
          <AppText variant="caption" tone="secondary">
            {relativeTime(r.time)}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

/* ── Time capsules: seal a note that opens on a future date ── */

export function CapsulesView({ capsules, onChanged }: { capsules: TimeCapsuleItem[]; onChanged(): void }) {
  const { theme } = useTheme();
  const [writing, setWriting] = useState(false);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [when, setWhen] = useState<CapsuleWhen>("1y");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const seal = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await getApi().sealTimeCapsule({ title: title.trim(), message: message.trim(), unlockAt: capsuleUnlockAt(when) });
      setTitle("");
      setMessage("");
      setWriting(false);
      onChanged();
    } catch (e) {
      setError(errorText(e, "Couldn't seal your capsule."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: theme.spacing.xl }}>
      <AppText tone="secondary">Write a note to your future self. It stays sealed — even from you — until the day you pick.</AppText>
      {writing ? (
        <Card style={{ gap: theme.spacing.md }}>
          <Field label="Title" value={title} onChange={setTitle} max={80} placeholder="Open on my birthday" />
          <Field label="Message" value={message} onChange={setMessage} max={2000} multiline placeholder="Dear future me…" />
          <ChoiceChips label="Opens" options={CAPSULE_WHEN} value={when} onChange={(v) => v && setWhen(v)} />
          {error ? <Notice tone="error">{error}</Notice> : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button label="Cancel" variant="outline" flex onPress={() => setWriting(false)} />
            <Button label="Seal" icon="lock-closed" flex loading={busy} disabled={!title.trim() || !message.trim()} onPress={() => void seal()} />
          </View>
        </Card>
      ) : (
        <Button label="Seal a new capsule" icon="hourglass-outline" onPress={() => setWriting(true)} />
      )}
      {capsules.length ? (
        <Card padded={false}>
          {capsules.map((c, i) => (
            <Pressable
              key={c.id}
              accessibilityRole={c.locked ? undefined : "button"}
              disabled={c.locked}
              onPress={() => setOpen(open === c.id ? null : c.id)}
              style={{ gap: 6, paddingVertical: 13, borderBottomWidth: i === capsules.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
                <Icon name={c.locked ? "lock-closed" : "mail-open-outline"} size={20} color={c.locked ? theme.colors.textSecondary : theme.colors.accentInk} />
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong">{c.title}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {c.locked
                      ? `Opens ${opensIn(c.unlockAt)} · ${new Date(c.unlockAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`
                      : `Opened · sealed ${new Date(c.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`}
                  </AppText>
                </View>
              </View>
              {!c.locked && open === c.id && c.message ? <AppText style={{ paddingLeft: 32 }}>{c.message}</AppText> : null}
            </Pressable>
          ))}
        </Card>
      ) : (
        <Empty icon="hourglass-outline" text="No capsules yet." />
      )}
    </View>
  );
}

/* ── Private journal ── */

const MOODS: readonly { value: (typeof PROFILE_MOODS)[number]; label: string }[] = PROFILE_MOODS.map((m) => ({ value: m, label: m }));

export function JournalView({ entries, onChanged }: { entries: Extract<HubSection, { key: "journal" }>["entries"]; onChanged(): void }) {
  const { theme } = useTheme();
  const [content, setContent] = useState("");
  const [mood, setMood] = useState<(typeof PROFILE_MOODS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (busy || !content.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await getApi().writeJournal({ content: content.trim(), mood });
      setContent("");
      setMood(null);
      onChanged();
    } catch (e) {
      setError(errorText(e, "Couldn't save your entry."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: theme.spacing.xl }}>
      <Card style={{ gap: theme.spacing.md }}>
        <Field label="New entry" value={content} onChange={setContent} max={2000} multiline placeholder="What's on your mind?" />
        <ChoiceChips<(typeof PROFILE_MOODS)[number]> label="Mood (optional)" options={MOODS} value={mood} onChange={setMood} allowNone />
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Button label="Save entry" icon="lock-closed-outline" loading={busy} disabled={!content.trim()} onPress={() => void save()} />
        <AppText variant="caption" tone="secondary">
          Only you can ever read your journal.
        </AppText>
      </Card>
      {entries.length ? (
        <Card padded={false}>
          {entries.map((e, i) => (
            <View key={e.id} style={{ gap: 4, paddingVertical: 13, borderBottomWidth: i === entries.length - 1 ? 0 : 1, borderBottomColor: theme.colors.border }}>
              <AppText variant="caption" tone="secondary">
                {new Date(e.createdAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                {e.mood ? ` · ${e.mood}` : ""}
              </AppText>
              <AppText>{e.content}</AppText>
            </View>
          ))}
        </Card>
      ) : (
        <Empty icon="book-outline" text="No entries yet." />
      )}
    </View>
  );
}
