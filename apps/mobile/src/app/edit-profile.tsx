/**
 * Edit profile — the website's profile editor (features/social/identity-field-editor.tsx) on the phone:
 * photo and cover (change from the library or camera, or remove), name, username, bio, status, website, mood,
 * accent, who can see the profile, and the place shown on it. Fields save together to PATCH /api/profile, only
 * the ones that changed; the place saves to PUT /api/profile/location. A photo or cover saves at once, as on
 * the website. The server applies the same limits (name 40, username 3–20, bio 280, status 80).
 */
import {
  COUNTRIES,
  countryNameOf,
  FrenzsaveError,
  PROFILE_ACCENT_KEYS,
  PROFILE_ACCENT_LABELS,
  PROFILE_MOODS,
  type MemberLocation,
  type OwnProfile,
  type ProfileVisibility,
} from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { ChoiceChips, Field } from "@/components/forms";
import { Sheet, SheetRow } from "@/components/Sheet";
import { AppText, Avatar, Button, Icon, Notice, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { openPhotoMenu, type PhotoKind } from "@/features/me/profile-photo";
import { draftError, draftOf, profileChanges, type ProfileDraft } from "@/features/me/profile-edit";
import { useOwnProfile } from "@/features/me/use-profile";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const VISIBILITY: { value: ProfileVisibility; label: string }[] = [
  { value: "public", label: "Everyone" },
  { value: "followers", label: "Followers" },
  { value: "private", label: "Only me" },
];
const VISIBILITY_BLURB: Record<ProfileVisibility, string> = {
  public: "Anyone can see your profile and posts.",
  followers: "Only people who follow you.",
  private: "Your profile is hidden from everyone else.",
};
const PLACE_VISIBILITY: { value: MemberLocation["visibility"]; label: string }[] = [
  { value: "public", label: "Everyone" },
  { value: "friends", label: "Friends" },
  { value: "private", label: "Only me" },
];
const MOODS = PROFILE_MOODS.map((m) => ({ value: m, label: m }));
const ACCENTS = PROFILE_ACCENT_KEYS.map((a) => ({ value: a, label: PROFILE_ACCENT_LABELS[a] }));
const NO_PLACE: MemberLocation = { countryCode: null, city: null, visibility: "public" };

function samePlace(a: MemberLocation, b: MemberLocation): boolean {
  return a.countryCode === b.countryCode && (a.city ?? "").trim() === (b.city ?? "").trim() && a.visibility === b.visibility;
}

function message(e: unknown, fallback: string): string {
  if (e instanceof FrenzsaveError && e.message) return e.message;
  if (e instanceof Error && e.message && !(e instanceof FrenzsaveError)) return e.message;
  return fallback;
}

/** Cover and photo, each with its own change menu. */
function Pictures({
  name,
  avatarUrl,
  bannerUrl,
  busy,
  onPick,
}: {
  name: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  busy: PhotoKind | null;
  onPick(kind: PhotoKind): void;
}) {
  const { theme } = useTheme();
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={bannerUrl ? "Change cover" : "Add a cover"}
        onPress={() => onPick("banner")}
        style={{ height: 130, borderRadius: theme.radius.lg, overflow: "hidden", backgroundColor: theme.colors.fill }}
      >
        {bannerUrl ? (
          <Image source={{ uri: bannerUrl }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
        ) : (
          <LinearGradient colors={theme.colors.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1 }} />
        )}
        <View
          style={{
            position: "absolute",
            right: 10,
            bottom: 10,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: theme.radius.pill,
            backgroundColor: theme.colors.surface,
          }}
        >
          {busy === "banner" ? <ActivityIndicator size="small" color={theme.colors.text} /> : <Icon name="image-outline" size={16} />}
          <AppText variant="caption">{bannerUrl ? "Edit cover" : "Add cover"}</AppText>
        </View>
      </Pressable>
      <View style={{ alignItems: "center", marginTop: -48, gap: 6 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change profile photo" onPress={() => onPick("avatar")}>
          <View style={{ borderRadius: 999, borderWidth: 4, borderColor: theme.colors.background }}>
            <Avatar uri={avatarUrl} size={96} label={`${name}'s photo`} />
          </View>
          <View
            style={{
              position: "absolute",
              right: 2,
              bottom: 2,
              width: 30,
              height: 30,
              borderRadius: 15,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.brand,
            }}
          >
            {busy === "avatar" ? (
              <ActivityIndicator size="small" color={theme.colors.brandForeground} />
            ) : (
              <Icon name="camera" size={16} color={theme.colors.brandForeground} />
            )}
          </View>
        </Pressable>
      </View>
    </View>
  );
}

/** Search the website's country list. */
function CountrySheet({ visible, onClose, onPick }: { visible: boolean; onClose(): void; onPick(code: string | null): void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Country" tall>
      {visible ? <CountryList onPick={onPick} /> : null}
    </Sheet>
  );
}

function CountryList({ onPick }: { onPick(code: string | null): void }) {
  const { theme } = useTheme();
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? COUNTRIES.filter(([code, name]) => name.toLowerCase().includes(t) || code.toLowerCase() === t) : COUNTRIES;
  }, [q]);
  return (
    <View style={{ flex: 1 }}>
      <TextInput
        accessibilityLabel="Search countries"
        value={q}
        onChangeText={setQ}
        placeholder="Search"
        placeholderTextColor={theme.colors.textSecondary}
        autoCorrect={false}
        style={{
          marginHorizontal: theme.spacing.lg,
          marginBottom: theme.spacing.sm,
          height: 44,
          borderRadius: theme.radius.md,
          backgroundColor: theme.colors.fill,
          paddingHorizontal: 12,
          color: theme.colors.text,
          fontSize: 16,
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={([code]) => code}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={q ? undefined : <SheetRow icon={<Icon name="close-circle-outline" size={20} />} label="No country" onPress={() => onPick(null)} />}
        renderItem={({ item: [code, name] }) => <SheetRow icon={<AppText variant="caption">{code}</AppText>} label={name} onPress={() => onPick(code)} />}
      />
    </View>
  );
}

function Form({ p, onSaved }: { p: OwnProfile; onSaved(): void }) {
  const { theme } = useTheme();
  const before = useMemo(() => draftOf(p), [p]);
  const [d, setD] = useState<ProfileDraft>(before);
  const set = <K extends keyof ProfileDraft>(k: K, v: ProfileDraft[K]) => setD((s) => ({ ...s, [k]: v }));

  const [avatarUrl, setAvatarUrl] = useState(p.avatarUrl);
  const [bannerUrl, setBannerUrl] = useState(p.bannerUrl);
  const [busyPhoto, setBusyPhoto] = useState<PhotoKind | null>(null);

  const [placeBefore, setPlaceBefore] = useState<MemberLocation | null>(null);
  const [place, setPlace] = useState<MemberLocation>(NO_PLACE);
  const [countryOpen, setCountryOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    getApi()
      .location(ac.signal)
      .then((loc) => {
        const l = loc ?? NO_PLACE;
        setPlaceBefore(l);
        setPlace(l);
      })
      .catch(() => {
        // fail open: the place section stays hidden rather than overwrite a place it couldn't read
      });
    return () => ac.abort();
  }, []);

  const changes = profileChanges(before, d);
  const placeChanged = placeBefore !== null && !samePlace(placeBefore, place);
  const changed = Object.keys(changes).length > 0 || placeChanged;

  function pickPhoto(kind: PhotoKind) {
    setError(null);
    openPhotoMenu(kind, kind === "avatar" ? !!avatarUrl : !!bannerUrl, {
      onBusy: (on) => setBusyPhoto(on ? kind : null),
      onDone: (url) => (kind === "avatar" ? setAvatarUrl : setBannerUrl)(url),
      onError: setError,
    });
  }

  async function save() {
    const bad = draftError(d);
    if (bad) {
      setError(bad);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (Object.keys(changes).length > 0) await getApi().updateProfile(changes);
      if (placeChanged) {
        const city = (place.city ?? "").trim();
        await getApi().saveLocation({ countryCode: place.countryCode, city: city || null, visibility: place.visibility });
      }
      onSaved();
    } catch (e) {
      setError(message(e, "Your changes didn't save. Try again."));
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      <Pictures name={d.name || p.handle} avatarUrl={avatarUrl} bannerUrl={bannerUrl} busy={busyPhoto} onPick={pickPhoto} />
      <Field label="Name" value={d.name} onChange={(v) => set("name", v)} max={40} placeholder="Your name" />
      <Field
        label="Username"
        value={d.handle}
        onChange={(v) => set("handle", v)}
        max={20}
        prefix="@"
        placeholder="yourname"
        hint="Links to your old @username send people to your new one."
      />
      <Field label="Bio" value={d.bio} onChange={(v) => set("bio", v)} max={280} multiline placeholder="Tell people about yourself" />
      <Field label="Status" value={d.status} onChange={(v) => set("status", v)} max={80} placeholder="What are you up to?" />
      <Field label="Website" value={d.website} onChange={(v) => set("website", v)} max={200} keyboardType="url" placeholder="yoursite.com" />
      <ChoiceChips label="Mood" options={MOODS} value={d.mood} onChange={(v) => set("mood", v)} allowNone />
      <ChoiceChips label="Accent" options={ACCENTS} value={d.accent} onChange={(v) => set("accent", v)} allowNone />
      <View style={{ gap: 8 }}>
        <AppText variant="caption" tone="secondary">
          Who can see your profile
        </AppText>
        <Segmented label="Who can see your profile" options={VISIBILITY} value={d.visibility} onChange={(v) => set("visibility", v)} />
        <AppText variant="caption" tone="secondary">
          {VISIBILITY_BLURB[d.visibility]}
        </AppText>
      </View>

      {placeBefore ? (
        <View style={{ gap: theme.spacing.md }}>
          <AppText variant="caption" tone="secondary">
            Place
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Country"
            onPress={() => setCountryOpen(true)}
            style={{
              minHeight: 52,
              borderRadius: theme.radius.md,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              paddingHorizontal: 14,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <AppText tone={place.countryCode ? "primary" : "secondary"}>
              {place.countryCode ? (countryNameOf(place.countryCode) ?? place.countryCode) : "Choose a country"}
            </AppText>
            <Icon name="chevron-down" size={18} />
          </Pressable>
          <Field label="City" value={place.city ?? ""} onChange={(v) => setPlace((s) => ({ ...s, city: v }))} max={60} placeholder="Your city" />
          <ChoiceChips
            label="Who sees your place"
            options={PLACE_VISIBILITY}
            value={place.visibility}
            onChange={(v) => v && setPlace((s) => ({ ...s, visibility: v }))}
          />
        </View>
      ) : null}

      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button label={saving ? "Saving…" : "Save"} onPress={() => void save()} disabled={!changed || saving} />
      <CountrySheet
        visible={countryOpen}
        onClose={() => setCountryOpen(false)}
        onPick={(code) => {
          setPlace((s) => ({ ...s, countryCode: code }));
          setCountryOpen(false);
        }}
      />
    </View>
  );
}

export default function EditProfileScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { state } = useOwnProfile(auth.session?.user.id ?? null, signedIn);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen band>
        <ScreenHeader title="Edit profile" />
        {state.status === "ready" ? (
          <Form key={state.profile.id} p={state.profile} onSaved={() => router.back()} />
        ) : state.status === "error" ? (
          <Notice tone="error">{state.message}</Notice>
        ) : !signedIn ? (
          <Button label="Sign in" onPress={() => router.push("/sign-in")} />
        ) : (
          <ActivityIndicator style={{ marginTop: theme.spacing.xl }} color={theme.colors.textSecondary} />
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
