"use client";

import dynamic from "next/dynamic";

/*
  The install card for the bottom-nav pages that live OUTSIDE the app shell —
  the guest History (/history) and guest Profile (/profile) tabs. The app shell
  carries it in AppOverlays. Code-split and client-only, so the card's chunk loads
  after hydration and adds nothing to first paint.
*/
const IosInstallPrompt = dynamic(() => import("@/features/notifications/ios-install-prompt").then((m) => m.IosInstallPrompt), { ssr: false });

export function InstallPromptMount() {
  return <IosInstallPrompt />;
}
