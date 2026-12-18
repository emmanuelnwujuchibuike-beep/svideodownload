/**
 * Add Frenz Coins — the same Bachs hosted checkout the website uses (POST /api/coin/deposits). The server records the
 * attempt first and returns the checkout; the app opens it in the in-app browser, and when that closes asks the server
 * to verify the reference with Bachs (a redirect is never proof of payment). The Bachs webhook credits it either way,
 * so closing the app mid-payment loses nothing.
 */
import {
  FrenzsaveError,
  fcText,
  giftKey,
  type BankTransferInfo,
  type CoinWallet,
} from "@frenzsave/sdk";
import { useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Button, Notice, Segmented } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { BankTransferPanel } from "./BankTransferPanel";
import { depositAmount, depositResultText, usdText } from "./deposit";
import { confirmLeave, openAfterConfirm } from "@/features/links/leave";

type Way = "checkout" | "bank";
const WAYS: { value: Way; label: string }[] = [
  { value: "checkout", label: "Card or crypto" },
  { value: "bank", label: "Bank transfer" },
];

type Result = {
  tone: "success" | "info" | "error";
  text: string;
  reference?: string;
};

export function AddCoinsSheet({
  visible,
  coin,
  onClose,
  onDone,
}: {
  visible: boolean;
  coin: CoinWallet;
  onClose(): void;
  onDone(): void;
}) {
  const { theme } = useTheme();
  const rules = coin.deposits;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // One key per intended amount: a retry after a network drop reuses the same attempt instead of opening a second one.
  const key = useRef<{ cents: number; key: string } | null>(null);

  const amount = depositAmount(text, coin.centsPerCoin, rules);
  const [way, setWay] = useState<Way>("checkout");
  // the bank-transfer details, read when the sheet opens; the choice shows only while the server says it's available
  const [bank, setBank] = useState<BankTransferInfo | null>(null);
  useEffect(() => {
    if (!visible) return;
    const ctl = new AbortController();
    getApi()
      .bankTransferInfo(ctl.signal)
      .then(
        (b) => !ctl.signal.aborted && setBank(b.available ? b : null),
        () => undefined,
      );
    return () => ctl.abort();
  }, [visible]);
  const showBank = way === "bank" && !!bank;

  const verify = async (reference: string, holdHours: number) => {
    try {
      const check = await getApi().verifyCoinDeposit(reference);
      setResult({
        ...depositResultText(check.status, holdHours),
        reference: check.status === "pending" ? reference : undefined,
      });
      if (check.status === "on_hold") {
        key.current = null;
        setText("");
      }
    } catch {
      setResult({
        tone: "info",
        text: depositResultText("pending", holdHours).text,
        reference,
      });
    }
    onDone();
  };

  const start = async () => {
    if (!amount.ok || busy) return;
    if (key.current?.cents !== amount.amountCents)
      key.current = {
        cents: amount.amountCents,
        key: giftKey().replace("gift_", "dep_"),
      };
    // say where the payment happens before anything is started (owner: never a website without a warning)
    if (!(await confirmLeave("Bachs secure checkout", "You'll pay on Bachs, our payment partner, then come back here."))) return;
    setBusy(true);
    setResult(null);
    try {
      const dep = await getApi().startCoinDeposit(
        amount.amountCents,
        key.current.key,
      );
      await openAfterConfirm(dep.url);
      await verify(dep.reference, dep.holdHours);
    } catch (e) {
      setResult({
        tone: "error",
        text:
          e instanceof FrenzsaveError && e.message
            ? e.message
            : "Couldn't open the checkout. Nothing was charged — try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const hint =
    !amount.ok && amount.reason === "range"
      ? `Add between ${fcText(rules.minCents, coin.centsPerCoin)} and ${fcText(rules.maxCents, coin.centsPerCoin)} at a time.`
      : !amount.ok && amount.reason === "invalid"
        ? "Enter an amount like 10 or 12.50."
        : null;

  return (
    <Sheet visible={visible} onClose={onClose} title="Add Frenz Coins">
      <View
        style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}
      >
        {bank ? (
          <Segmented<Way>
            label="How you pay"
            options={WAYS}
            value={way}
            onChange={setWay}
          />
        ) : null}
        {showBank && bank ? (
          <BankTransferPanel info={bank} centsPerCoin={coin.centsPerCoin} />
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 14,
                height: 52,
                borderRadius: theme.radius.md,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              }}
            >
              <TextInput
                accessibilityLabel="Number of Frenz Coins to add"
                value={text}
                onChangeText={(t) => (setText(t), setResult(null))}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.textSecondary}
                style={{
                  flex: 1,
                  color: theme.colors.text,
                  fontSize: 22,
                  fontFamily: theme.typography.title.fontFamily,
                }}
              />
              <AppText tone="secondary">Frenz Coins</AppText>
            </View>
            {amount.ok ? (
              <AppText variant="bodyStrong">
                You pay {usdText(amount.amountCents)}
              </AppText>
            ) : (
              <AppText variant="caption" tone="secondary">
                {fcText(rules.minCents, coin.centsPerCoin)} to{" "}
                {fcText(rules.maxCents, coin.centsPerCoin)} at a time.
              </AppText>
            )}
            {hint ? <Notice tone="error">{hint}</Notice> : null}
            {result ? <Notice tone={result.tone}>{result.text}</Notice> : null}
            {result?.reference ? (
              <Button
                label="Check again"
                variant="outline"
                icon="refresh"
                disabled={busy}
                onPress={() => void verify(result.reference!, rules.holdHours)}
              />
            ) : null}
            <Button
              label={busy ? "Opening checkout…" : "Continue to payment"}
              icon="card-outline"
              disabled={!amount.ok || busy}
              onPress={() => void start()}
            />
            <AppText
              variant="caption"
              tone="secondary"
              style={{ textAlign: "center" }}
            >
              Paid securely through Bachs by card or crypto. In Nigeria
              you&apos;re charged in naira.
              {rules.holdHours > 0
                ? ` New coins are on hold for ${rules.holdHours === 1 ? "1 hour" : `${rules.holdHours} hours`} before you can spend them.`
                : ""}
            </AppText>
          </>
        )}
      </View>
    </Sheet>
  );
}
