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
];
