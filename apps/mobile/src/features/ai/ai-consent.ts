/**
 * Frenz AI's notice before first use (Apple 5.1.2(i): say plainly what goes to a third-party AI and ask first). The
 * words follow the Frenz AI Use Policy (lib/sdk/policies.ts) — the providers named here are the ones the routes call.
 * Asked once per device; the policy stays readable in Settings.
 */
import { Alert } from "react-native";
import type { Href } from "expo-router";

import { secureStore } from "@/lib/secure-storage";

export const AI_CONSENT_KEY = "frenz_ai_consent_v1";

export const AI_CONSENT_TITLE = "Before you use Frenz AI";
export const AI_CONSENT_BODY =
  "Frenz AI sends only what you give a tool to the AI provider that runs it: your messages, text or chosen photo go to Anthropic (Claude), and video descriptions go to Kling AI. " +
  "Nothing else from your account is sent. AI can make mistakes, and Frenz AI won't make sexual or harmful content.";

export async function hasAiConsent(): Promise<boolean> {
  try {
    return (await secureStore().getItem(AI_CONSENT_KEY)) === "yes";
  } catch {
    return false;
  }
}

/** Asks once; resolves true when the member agrees (now or before). "Read the policy" opens it and asks again later. */
export async function ensureAiConsent(router: { push(href: Href): void }): Promise<boolean> {
  if (await hasAiConsent()) return true;
  return new Promise((resolve) => {
    Alert.alert(AI_CONSENT_TITLE, AI_CONSENT_BODY, [
      { text: "Read the AI policy", onPress: () => (router.push("/policy/ai-policy"), resolve(false)) },
      { text: "Not now", style: "cancel", onPress: () => resolve(false) },
      {
        text: "Agree",
        onPress: () => {
          void secureStore().setItem(AI_CONSENT_KEY, "yes").catch(() => undefined);
          resolve(true);
        },
      },
    ]);
  });
}
