/**
 * The 18+ check (owner, 2026-12-19: Frenz is 18+ and members confirm their age when they join). Date of birth plus a
 * confirmation, once; the server decides and keeps only the outcome (and the birthday's month and day for the
 * birthday message), never the full date — website app/api/age.
 *
 * A member under 18 can't use Frenz: they see when they may come back, and can sign out.
 */
import { FrenzsaveError } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Field, FormGroup, SwitchRow } from "@/components/forms";
import { AppText, Button, Icon, Notice, Screen } from "@/components/ui";
import { setAge, useAge } from "@/features/exclusive/age-store";
import { dobIso } from "@/features/exclusive/exclusive-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

function longDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

export default function AgeCheck() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const key = auth.status === "signed-in" ? (auth.session?.user.id ?? null) : null;
  const age = useAge(key);
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // nowhere to go back to until this is answered
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, []);
  // answered (here or on the website), or signed out: on into the app
  useEffect(() => {
    if (!key || age?.status === "adult") {
      // opened from a post that asked for it: back to that post; sent by the gate: into the app
      if (key && router.canGoBack()) router.back();
      else router.replace("/");
    }
  }, [key, age?.status, router]);

  const iso = dobIso(day, month, year);
  const submit = () => {
    if (!key) return;
    if (!iso) return setMsg("Enter a real date of birth.");
    setBusy(true);
    setMsg(null);
    getApi()
      .confirmAge(iso, confirm)
      .then(
        (out) => setAge(key, { status: out.status, eligibleOn: out.eligibleOn }),
        (e: unknown) => setMsg(e instanceof FrenzsaveError && e.message ? e.message : "That didn't save. Try again."),
      )
      .finally(() => setBusy(false));
  };

  if (age?.status === "minor") {
    return (
      <Screen edges={["top", "bottom"]} contentStyle={{ paddingTop: theme.spacing.xxxl, alignItems: "center" }}>
        <Icon name="lock-closed-outline" size={44} color={theme.colors.textSecondary} />
        <AppText variant="title" style={{ textAlign: "center" }}>
          Frenz is for people 18 and over
        </AppText>
        <AppText tone="secondary" style={{ textAlign: "center" }}>
          {age.eligibleOn ? `You can come back on ${longDate(age.eligibleOn)}.` : "You can come back once you're 18."}
        </AppText>
        <Button label="Sign out" variant="outline" onPress={() => void auth.signOut()} />
      </Screen>
    );
  }

  return (
    <Screen edges={["top", "bottom"]} contentStyle={{ paddingTop: theme.spacing.xxl }}>
      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">Confirm your age</AppText>
        <AppText tone="secondary">Frenz is for people 18 and over. We keep only whether you&apos;re 18 or older and your birthday&apos;s day and month — never your full date of birth.</AppText>
      </View>
      {msg ? <Notice tone="error">{msg}</Notice> : null}
      <View style={{ flexDirection: "row", gap: theme.spacing.md }}>
        <View style={{ flex: 1 }}>
          <Field label="Day" value={day} onChange={setDay} max={2} placeholder="DD" keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Month" value={month} onChange={setMonth} max={2} placeholder="MM" keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1.4 }}>
          <Field label="Year" value={year} onChange={setYear} max={4} placeholder="YYYY" keyboardType="number-pad" />
        </View>
      </View>
      <FormGroup>
        <SwitchRow title="I'm 18 or older" detail="I confirm the date above is my real date of birth." value={confirm} onChange={setConfirm} last />
      </FormGroup>
      <Button label="Continue" onPress={submit} loading={busy} disabled={busy || !iso || !key} />
      <Button label="Sign out" variant="outline" onPress={() => void auth.signOut()} />
    </Screen>
  );
}
