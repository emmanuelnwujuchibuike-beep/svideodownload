/**
 * Send a gift — the app's version of the website's gift sheet (features/gift/gift-sheet.tsx). Pick a sticker, how
 * many (1–10) and an optional note, confirm, and it's sent with your Gift Coins. Used in a chat and on someone's
 * profile (there the 1:1 chat it lands in is found or created only when Send is pressed).
 *
 * Money rules are the server's: the member sends the sticker's revision and unit price they SAW, the database
 * multiplies and checks the whole batch, and a changed price is refused and shown again. One idempotency key per
 * intended send, so a retry is the same gift. The phone's unlock (Face ID / passcode) is asked first unless the member
 * turned "Gifts" off in Face ID & passcode; then an "are you sure?" that can be skipped for a week (remembered on this phone only — the server never relies on it).
 */
import {
  coinText,
  FrenzsaveError,
  GIFT_BATCH_MAX,
  GIFT_NOTE_MAX,
  giftFailureText,
  giftKey,
  giftNote,
  type GiftGallery,
  type GiftSticker,
} from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, TextInput, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Avatar, Button, Icon, Notice } from "@/components/ui";
import { Sticker } from "./Sticker";
import { getApi } from "@/lib/api";
import { confirmWalletPayment } from "@/lib/device-lock";
import { secureStore } from "@/lib/secure-storage";
import { useTheme } from "@/theme/ThemeProvider";

export type GiftRecipient = { userId: string; name: string; avatarUrl: string | null };

const SKIP_KEY = "frenz.gift-confirm-skip-until";
const WEEK = 7 * 24 * 60 * 60 * 1000;

async function confirmSkipped(): Promise<boolean> {
  try {
    return Number((await secureStore().getItem(SKIP_KEY)) ?? 0) > Date.now();
  } catch {
    return false;
  }
}

/** The last gallery this session saw: the sheet opens on it at once and refreshes behind it (the server re-checks every price on Send). */
let lastGallery: GiftGallery | null = null;

const RARITY: Record<GiftSticker["rarity"], string | null> = { common: null, rare: "Rare", epic: "Epic", legendary: "Legendary" };

export function GiftSheet({
  visible,
  conversationId,
  recipients,
  requireChoice = false,
  postId = null,
  storyId = null,
  onClose,
  onSent,
  onPosted,
}: {
  visible: boolean;
  /** The chat the gift goes into; null on a profile: the 1:1 chat with the one recipient is found on Send. */
  conversationId: string | null;
  recipients: GiftRecipient[];
  /** A group: the sender picks who the gift is for. */
  requireChoice?: boolean;
  /** Sent from a post (the feed's Gift button): the gift lands ON the post, in its comments, never in a chat (0304). */
  postId?: string | null;
  /** Sent from a story: the 1:1 chat with its author, found or created on Send with the story's own checks (the website's). */
  storyId?: string | null;
  onClose(): void;
  onSent?(conversationId: string): void;
  /** A gift sent on a post: it now shows in the post's comments. */
  onPosted?(): void;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  const [data, setData] = useState<GiftGallery | null>(lastGallery);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<GiftSticker | null>(null);
  const [to, setTo] = useState<GiftRecipient | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const key = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    if (!visible) return;
    const ctl = new AbortController();
    getApi()
      .giftGallery(ctl.signal)
      .then(
        (g) => {
          if (ctl.signal.aborted) return;
          lastGallery = g;
          setData(g);
          setError(null);
        },
        (e: unknown) => !ctl.signal.aborted && setError(e instanceof FrenzsaveError && e.message ? e.message : "Couldn't load the gifts."),
      );
    return () => ctl.abort();
  }, [visible]);

  const close = () => {
    setChosen(null);
    setQuantity(1);
    setNote("");
    setSendError(null);
    setTo(null);
    onClose();
  };

  const recipient = requireChoice ? to : (recipients[0] ?? null);
  const available = data?.wallet.available ?? 0;
  const total = chosen ? chosen.priceFgc * quantity : 0;
  const short = !!chosen && total > available;
  const noteCheck = giftNote(note);

  const send = async () => {
    if (!chosen || !recipient || sending || short || !noteCheck.ok) return;
    const sig = `${postId ?? conversationId ?? storyId ?? recipient.userId}:${recipient.userId}:${chosen.id}:${chosen.revision}:${chosen.priceFgc}:${quantity}:${noteCheck.note ?? ""}`;
    if (key.current?.sig !== sig) key.current = { sig, key: giftKey() };
    if (!(await confirmWalletPayment(`Send ${chosen.name ?? "this gift"}`, "gift"))) return;
    setSending(true);
    setSendError(null);
    try {
      const api = getApi();
      const chatId = postId
        ? null
        : (conversationId ?? (storyId ? (await api.storyGiftConversation(storyId)).conversationId : (await api.giftConversation(recipient.userId)).conversationId));
      const res = await api.sendGift({
        ...(postId ? { place: { kind: "post" as const, id: postId } } : { conversationId: chatId! }),
        recipientId: requireChoice ? recipient.userId : null,
        stickerId: chosen.id,
        expectedRevision: chosen.revision,
        expectedPriceFgc: chosen.priceFgc,
        quantity,
        note: noteCheck.note,
        idempotencyKey: key.current.key,
      });
      key.current = null;
      const left = typeof res.balanceAfter === "number" ? ` · ${coinText(res.balanceAfter)} left` : "";
      close();
      if (chatId) onSent?.(chatId);
      else onPosted?.();
      Alert.alert(res.quantity > 1 ? `${res.quantity} gifts sent` : "Gift sent", `${coinText(res.totalFgc)} Gift Coins${left}`);
    } catch (e) {
      const details = e instanceof FrenzsaveError ? (e.details as { reason?: string; current?: { revision: number; priceFgc: number } } | undefined) : undefined;
      if (details?.reason === "sticker_changed" && details.current) {
        // the server's price replaces what was shown; the member confirms again (a new key for the new price)
        setChosen({ ...chosen, revision: details.current.revision, priceFgc: details.current.priceFgc });
      }
      setSendError(giftFailureText(details?.reason ?? null, e instanceof Error ? e.message : null));
    } finally {
      setSending(false);
    }
  };

  const onSendTap = async () => {
    if (!chosen || !recipient) return;
    if (await confirmSkipped()) return void send();
    Alert.alert(
      "Send this gift?",
      `${quantity > 1 ? `${quantity} × ${chosen.name}` : chosen.name} to ${recipient.name} for ${coinText(total)} Gift Coins. Gifts can't be taken back once sent.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send, and don't ask for a week",
          onPress: () => {
            void secureStore()
              .setItem(SKIP_KEY, String(Date.now() + WEEK))
              .catch(() => undefined);
            void send();
          },
        },
        { text: "Send", style: "default", onPress: () => void send() },
      ],
    );
  };

  const balance = (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.sm }}>
      <AppText variant="heading">{chosen ? chosen.name : "Send a gift"}</AppText>
      <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft }}>
        <AppText variant="caption" tone="accent" style={{ fontWeight: "700" }}>
          {data ? `${coinText(available)} Gift Coins` : "…"}
        </AppText>
      </View>
    </View>
  );

  return (
    <Sheet visible={visible} onClose={close} tall>
      {balance}
      {!data ? (
        <View style={{ padding: theme.spacing.xl, alignItems: "center" }}>{error ? <Notice tone="error">{error}</Notice> : <ActivityIndicator color={theme.colors.textSecondary} />}</View>
      ) : !data.giftingReady ? (
        <View style={{ padding: theme.spacing.lg }}>
          <Notice tone="info">Gifts aren&apos;t available yet.</Notice>
        </View>
      ) : !chosen ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg, gap: theme.spacing.sm }}>
          {data.wallet.pending > 0 ? (
            <AppText variant="caption" tone="secondary">
              {coinText(data.wallet.pending)} Gift Coins from gifts you received are on hold — not spendable yet.
            </AppText>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {data.stickers.map((s) => {
              const locked = s.priceFgc > available;
              const tag = RARITY[s.rarity];
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.name}, ${coinText(s.priceFgc)} Gift Coins${locked ? ", more Gift Coins needed" : ""}`}
                  onPress={() => (setChosen(s), setQuantity(1), setSendError(null))}
                  style={({ pressed }) => ({ width: "30.5%", alignItems: "center", gap: 4, padding: 8, borderRadius: 18, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, transform: [{ scale: pressed ? 0.96 : 1 }] })}
                >
                  <Sticker url={s.imageUrl} size={64} />
                  <AppText variant="caption" numberOfLines={1}>
                    {s.name}
                  </AppText>
                  <AppText variant="caption" tone={locked ? "secondary" : "accent"} style={{ fontWeight: "700" }}>
                    {coinText(s.priceFgc)}
                  </AppText>
                  {tag ? (
                    <AppText variant="caption" tone="secondary" style={{ fontSize: 11 }}>
                      {tag}
                    </AppText>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          {!data.stickers.length ? <AppText tone="secondary">No gifts to choose from yet.</AppText> : null}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg, gap: theme.spacing.md }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", gap: 4 }}>
            <Sticker key={chosen.id} url={chosen.imageUrl ?? chosen.animationUrl} size={120} loop />
            {chosen.description ? (
              <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
                {chosen.description}
              </AppText>
            ) : null}
          </View>

          {requireChoice ? (
            <View style={{ gap: 6 }}>
              <AppText variant="caption" tone="secondary">
                Who is it for?
              </AppText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {recipients.map((r) => {
                  const on = to?.userId === r.userId;
                  return (
                    <Pressable key={r.userId} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={r.name} onPress={() => setTo(r)} style={{ alignItems: "center", gap: 4, width: 64, opacity: on || !to ? 1 : 0.55 }}>
                      <Avatar uri={r.avatarUrl} size={48} ring={on} label={`${r.name}'s photo`} />
                      <AppText variant="caption" numberOfLines={1}>
                        {r.name}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <AppText variant="bodyStrong">How many</AppText>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Fewer" disabled={quantity <= 1 || sending} onPress={() => setQuantity((q) => Math.max(1, q - 1))} style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.fill, opacity: quantity <= 1 ? 0.4 : 1 }}>
                <Icon name="remove" size={18} />
              </Pressable>
              <AppText variant="bodyStrong" accessibilityLabel={`Quantity ${quantity}`} style={{ minWidth: 24, textAlign: "center" }}>
                {quantity}
              </AppText>
              <Pressable accessibilityRole="button" accessibilityLabel="More" disabled={quantity >= GIFT_BATCH_MAX || sending} onPress={() => setQuantity((q) => Math.min(GIFT_BATCH_MAX, q + 1))} style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.fill, opacity: quantity >= GIFT_BATCH_MAX ? 0.4 : 1 }}>
                <Icon name="add" size={18} />
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 4 }}>
            <TextInput
              accessibilityLabel="Note (optional)"
              value={note}
              onChangeText={setNote}
              placeholder="Add a note (optional)"
              placeholderTextColor={theme.colors.textSecondary}
              maxLength={GIFT_NOTE_MAX * 2}
              style={{ height: 46, paddingHorizontal: 14, borderRadius: theme.radius.md, borderWidth: 1, borderColor: noteCheck.ok ? theme.colors.border : theme.colors.danger, backgroundColor: theme.colors.surface, color: theme.colors.text, fontSize: 16 }}
            />
            <AppText variant="caption" tone={noteCheck.ok ? "secondary" : "danger"} style={{ alignSelf: "flex-end" }}>
              {noteCheck.ok ? `${[...note.trim()].length}/${GIFT_NOTE_MAX}` : noteCheck.reason === "note_too_long" ? `${[...note.trim()].length}/${GIFT_NOTE_MAX} — too long` : "Plain text on one line"}
            </AppText>
          </View>

          {sendError ? <Notice tone="error">{sendError}</Notice> : null}

          {short ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Notice tone="info">{`This needs ${coinText(total)} Gift Coins — you have ${coinText(available)}.`}</Notice>
              <Button label="Get Gift Coins in your wallet" onPress={() => (close(), router.push("/wallet"))} />
            </View>
          ) : (
            <Button
              label={sending ? "Sending…" : `${quantity > 1 ? `Send ${quantity} gifts` : "Send gift"} · ${coinText(total)}`}
              disabled={sending || !recipient || !noteCheck.ok}
              onPress={() => void onSendTap()}
            />
          )}
          {requireChoice && !to ? (
            <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
              Choose who it&apos;s for first.
            </AppText>
          ) : null}
          <Button label="Choose another gift" variant="outline" onPress={() => (setChosen(null), setSendError(null))} />
        </ScrollView>
      )}
    </Sheet>
  );
}
