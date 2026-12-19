/** The Create page's menu (app/(tabs)/create.tsx). */
import type { Href } from "expo-router";

import type { IconName } from "@/components/ui";

export const SHARE: { id: string; icon: IconName; label: string; href: Href }[] = [
  { id: "post", icon: "create-outline", label: "Post", href: "/create/post" },
  { id: "reel", icon: "film-outline", label: "Reel", href: "/create/reel" },
  { id: "story", icon: "aperture-outline", label: "Story", href: "/create/story" },
];

/** The website's AI tools (each path is a page under app/(marketing)/ai — checked by create-page.test.ts). */
export const AI_TOOLS: { id: string; icon: IconName; label: string; tab: string; hint: string; cta: string; slots: string[]; path: string }[] = [
  { id: "text-to-video", icon: "videocam-outline", label: "Text to video", tab: "Text to\nvideo", hint: "Describe it and Frenz AI makes the video", cta: "Make video", slots: [], path: "/ai/text-to-video" },
  { id: "image-to-video", icon: "image-outline", label: "Image to video", tab: "Image to\nvideo", hint: "Bring a photo to life", cta: "Make video", slots: ["Add photo"], path: "/ai/image-to-video" },
  { id: "text-to-audio", icon: "pulse-outline", label: "Text to audio", tab: "Text to\naudio", hint: "Turn words into voice and sound", cta: "Make audio", slots: [], path: "/ai/text-to-audio" },
  { id: "lip-sync", icon: "mic-outline", label: "Lip sync", tab: "Lip\nsync", hint: "Match a video to any voice", cta: "Sync video", slots: ["Add video", "Add voice"], path: "/ai/lip-sync" },
  { id: "voice-clone", icon: "person-circle-outline", label: "Voice clone", tab: "Voice\nclone", hint: "Make your own voice for Frenz AI", cta: "Clone voice", slots: ["Add recordings"], path: "/ai/voice-cloning" },
];

/** A Frenz AI tool that runs inside the app: the screen it opens and how the typed prompt rides along. */
export type PanelTool = Omit<(typeof AI_TOOLS)[number], "path"> & { path?: string; route?: string };

/** The free Frenz AI tools built into the app (app/ai-chat.tsx, app/ai-write.tsx). Free on every platform. */
export const FREE_AI_TOOLS: PanelTool[] = [
  { id: "ask", icon: "chatbubble-ellipses-outline", label: "Ask Frenz AI", tab: "Ask\nFrenz AI", hint: "Ask Frenz AI anything", cta: "Ask", slots: [], route: "/ai-chat" },
  { id: "describe", icon: "image-outline", label: "Describe a photo", tab: "Photo to\nwords", hint: "Pick a photo and Frenz AI describes it", cta: "Pick photo", slots: ["Add photo"], route: "/ai-write?tool=describe" },
  { id: "caption", icon: "create-outline", label: "Write a caption", tab: "Write a\ncaption", hint: "Pick a photo and Frenz AI writes the caption", cta: "Pick photo", slots: ["Add photo"], route: "/ai-write?tool=caption" },
];

/**
 * The Create page's Frenz AI panel, per platform. The iPhone app sells nothing (App Store 3.1.1), so on iPhone the panel
 * holds only what runs free inside the app: your complimentary AI video and the free tools. It never opens a website
 * tool there. Android and the web keep the website's four tools; the free tools sit under the panel.
 */
export function aiPanelTools(os: string): PanelTool[] {
  const video = AI_TOOLS.find((t) => t.id === "text-to-video")!;
  const photo = AI_TOOLS.find((t) => t.id === "image-to-video")!;
  // Image to Video runs in the app everywhere now (2026-12-19), on the same complimentary allowance as Text to Video
  const lips = AI_TOOLS.find((t) => t.id === "lip-sync")!;
  const voice = AI_TOOLS.find((t) => t.id === "voice-clone")!;
  // 2026-12-19: Image to Video, Lip Sync and Voice Clone run in the app everywhere, on the free allowances on iPhone
  const ROUTES: Record<string, string> = { "text-to-video": "/ai-video", "image-to-video": "/ai-video?mode=image", "lip-sync": "/ai-lip-sync", "voice-clone": "/ai-voice-clone" };
  const inApp = (t: (typeof AI_TOOLS)[number]): PanelTool => (ROUTES[t.id] ? { ...t, route: ROUTES[t.id] } : t);
  return os === "ios" ? [inApp(video), inApp(photo), inApp(lips), inApp(voice), ...FREE_AI_TOOLS] : AI_TOOLS.map(inApp);
}
