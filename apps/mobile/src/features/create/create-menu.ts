/** The Create page's menu (app/(tabs)/create.tsx). */
import type { Href } from "expo-router";

import type { IconName } from "@/components/ui";

export const SHARE: { id: string; icon: IconName; label: string; href: Href }[] = [
  { id: "post", icon: "create-outline", label: "Post", href: "/create/post" },
  { id: "reel", icon: "film-outline", label: "Reel", href: "/create/reel" },
  { id: "story", icon: "aperture-outline", label: "Story", href: "/create/story" },
];

/** The website's AI tools (each path is a page under app/(marketing)/ai — checked by create-page.test.ts). */
export const AI_TOOLS: { id: string; icon: IconName; label: string; hint: string; path: string }[] = [
  { id: "text-to-video", icon: "videocam-outline", label: "Text to video", hint: "Describe it and Frenz AI makes the video", path: "/ai/text-to-video" },
  { id: "image-to-video", icon: "images-outline", label: "Image to video", hint: "Bring a photo to life", path: "/ai/image-to-video" },
  { id: "text-to-audio", icon: "musical-notes-outline", label: "Text to audio", hint: "Turn words into voice and sound", path: "/ai/text-to-audio" },
  { id: "lip-sync", icon: "mic-outline", label: "Lip sync", hint: "Match a video to any voice", path: "/ai/lip-sync" },
];
