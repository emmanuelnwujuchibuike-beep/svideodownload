import type { DownloadGuide } from "./types";

/*
  Snapchat: the extractor (server/extractors/snapchat.ts) reads PUBLIC Story pages (snapchat.com/@user, /t/ share links)
  and Spotlight clips, and rewrites Spotlight's watermarked share render to the clean file. It cannot reach private or
  friends-only stories, chats or snaps sent to you — and the copy never suggests it can.
*/
export const SNAPCHAT_GUIDES: DownloadGuide[] = [
  {
    slug: "save-snapchat-stories",
    kind: "tool",
    platform: "snapchat",
    name: "Save Snapchat Stories",
    title: "How to Save Snapchat Stories Without Screen Recording",
    description:
      "Still screenshotting or screen recording Snapchat stories? Save Stories and Spotlight in HD, no watermark, in seconds with Frenzsave.",
    h1: "Save Snapchat Stories & Spotlight Without Screen Recording",
    sub: "Paste a public Story or Spotlight link and keep the original file — sound, quality and all.",
    intro: [
      "Still screenshotting or screen recording Snapchat stories? Here's how to save them in full quality with Frenzsave.",
      "Creators, brands and public figures post Stories that anyone can watch, and Spotlight is Snapchat's public feed of short videos. Both disappear or get buried fast, which is why so many people reach for the screen recorder. There is a cleaner way: copy the link to the public Story or Spotlight, paste it above, and Frenzsave fetches the same file Snapchat plays — no status bar in the frame, no tap sounds over the audio, and nothing cropped.",
      "This works for public content only. Private stories, friends-only stories, chats and snaps someone sent you are not reachable by any link, so Frenzsave cannot and does not save them.",
    ],
    whyNot: {
      lead: "Screen recording a Story feels quick, but it quietly costs you the thing you wanted to keep: the clip as it was posted.",
      points: [
        { title: "It blurs the picture", body: "A recording re-encodes what is on your display, so fine detail and text in the snap come out softer than the original upload." },
        { title: "It films your phone, not the Story", body: "The progress bars at the top, the reply box, the time and any notification that slides in all end up burned into the video." },
        { title: "The sound suffers", body: "Recorders often capture the microphone or drop audio entirely if your phone is on silent, and a stray tap or call cuts the clip short." },
        { title: "Snaps advance on their own", body: "Stories move to the next snap automatically, so you end up holding the screen, re-watching and trimming several recordings." },
        { title: "Screenshots lose the video", body: "A screenshot keeps one frame of a moving snap and none of its sound." },
      ],
    },
    steps: [
      {
        title: "Copy the Story's link",
        body: "Open the public Story or the creator's public profile in Snapchat, tap the share arrow (or the three dots) and choose Copy Link. On a computer, copy the address of the snapchat.com page instead.",
        imageAlt: "Snapchat's share sheet on a public Story with the Copy Link option highlighted",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Come back to this page and tap Paste, or long-press the box and paste. Frenzsave reads the public page and lists every snap the Story contains.",
        imageAlt: "The Frenzsave paste box with a Snapchat Story link pasted in and the Download button",
      },
      {
        title: "Save the snaps you want",
        body: "Each snap in a multi-snap Story is shown separately, so pick the ones you want and save them — videos as MP4, photos as images — straight to your phone or computer.",
        imageAlt: "A list of snaps from one Snapchat Story, each with its own save button",
      },
    ],
    sections: [
      {
        h2: "Which Snapchat content you can save",
        paragraphs: [
          "Anything Snapchat shows to everyone without an add or a login can be saved: Stories posted publicly from a public profile, Spotlight videos, and snaps shared to the web with a snapchat.com link. If a Story opens in a browser for someone who is not your friend on Snapchat, Frenzsave can usually read it too.",
          "What stays out of reach is everything Snapchat keeps between people: private and friends-only Stories, Close Friends posts, chats, Memories and snaps sent directly to you. Those have no public link, and we would not want to bypass that even if we could.",
        ],
      },
      {
        h2: "Saving a Story with several snaps",
        paragraphs: [
          "A public Story is often a run of snaps — a few photos, a few short videos. Instead of recording them one after another while they auto-advance, Frenzsave lists each one as its own item. Photos save as images at the size Snapchat stored them; videos save as MP4 with their original sound.",
          "If a Story has expired by the time you paste the link, there is nothing left on Snapchat's side to fetch. Stories are public for 24 hours unless the creator saves them to a public profile, so save the ones you care about while they are still up.",
        ],
      },
      {
        h2: "Respect the creator",
        paragraphs: [
          "Saving a public Story to watch offline, to reference later or to keep a record of your own posts is what this is for. Re-uploading someone else's snaps as your own, or using them in a way the creator has not agreed to, is not — credit people, ask when in doubt, and follow Snapchat's terms.",
        ],
      },
    ],
    features: [
      { id: "hd", title: "Original quality", body: "You get the file Snapchat serves for the snap, not a re-recording of your screen." },
      { id: "stories", title: "Every snap in a Story", body: "Multi-snap Stories are split into separate photos and videos so you save exactly the ones you want." },
      { id: "no-watermark", title: "No watermark added", body: "Frenzsave never stamps its own mark on a file, and Spotlight clips are fetched without Snapchat's share watermark." },
      { id: "free", title: "Free to use", body: "Your first download needs no account; a free account keeps you going after that." },
      { id: "devices", title: "iPhone, Android and PC", body: "It runs in the browser, so there is no app to install on any device." },
    ],
    faqs: [
      { q: "Can I save a Snapchat Story without screen recording?", a: "Yes, if the Story is public. Copy its link in Snapchat, paste it into Frenzsave and save the snaps directly — the file is the one Snapchat plays, so there is no status bar, no notifications and no lost audio." },
      { q: "Can Frenzsave save private or friends-only Stories?", a: "No. Private, friends-only and Close Friends Stories, chats and snaps sent to you have no public link, so they cannot be saved here." },
      { q: "Can I save my own public Stories?", a: "Yes. If your Story is public, copy its link and paste it here to keep a full-quality copy — handy because Snapchat does not make exporting published Stories easy." },
      { q: "Why does my link say it can't be downloaded?", a: "The usual reasons are that the Story has expired, it is not public, or the link points to a profile with no current public Story. Open the link in a private browser window — if you can't watch it there, it isn't public." },
      { q: "Do photos in a Story save as well as videos?", a: "Yes. Each snap is listed on its own; photos save as images and videos as MP4 with their sound." },
      { q: "Where do the files go on iPhone?", a: "Safari asks where to put the file: save videos to Photos or to the Files app's Downloads folder. On Android they land in Downloads, and on a computer in your browser's download folder." },
    ],
    related: ["save-snapchat-spotlight", "save-instagram-stories", "tiktok-downloader-no-watermark", "record-screen-video-and-audio"],
    updated: "2026-11-28",
  },
  {
    slug: "save-snapchat-spotlight",
    kind: "tool",
    platform: "snapchat",
    name: "Save Snapchat Spotlight",
    title: "Save Snapchat Spotlight Videos Without Watermark",
    description: "Download Snapchat Spotlight videos as clean MP4 files without the share watermark. Paste the Spotlight link, save in seconds — free on Frenzsave.",
    h1: "Save Snapchat Spotlight Videos Without the Watermark",
    sub: "Spotlight's share copy carries a watermark. Frenzsave fetches the clean clip instead.",
    intro: [
      "Spotlight is Snapchat's public feed of short videos, and when you share one, Snapchat hands out a copy with its watermark across it. That copy is what most downloaders give you. Frenzsave asks for the clip itself, so you keep the video the creator posted — without the logo slapped on top.",
      "It takes one link: copy it from the Spotlight video in the app or from snapchat.com, paste it above, and save the MP4. Sound is included, and the video keeps its vertical shape for re-watching or for reference when you edit your own Spotlight posts.",
    ],
    whyNot: {
      lead: "Recording Spotlight off your screen is the slow way to get a worse copy.",
      points: [
        { title: "The interface comes with it", body: "Captions, the like and share buttons, the creator's name and your status bar are all baked into a screen recording." },
        { title: "Quality drops on the way", body: "Your phone re-compresses the recording, so motion gets blocky and on-screen text gets soft." },
        { title: "Audio gets messy", body: "Silent mode, the microphone or a notification sound can wreck the soundtrack you were trying to keep." },
        { title: "Shared copies carry a watermark", body: "Even saving through the share menu gives you the watermarked version, not the clean clip." },
        { title: "You have to trim it afterwards", body: "Recordings start and end where your finger did, not where the video did." },
      ],
    },
    steps: [
      {
        title: "Copy the Spotlight link",
        body: "On the Spotlight video, tap the share arrow and choose Copy Link. On the web, open the Spotlight page on snapchat.com and copy the address bar.",
        imageAlt: "A Snapchat Spotlight video with the share menu open and Copy Link selected",
      },
      {
        title: "Paste and fetch",
        body: "Paste the link into the box at the top of this page and tap Download. Frenzsave finds the clean video file behind the share page.",
        imageAlt: "Frenzsave fetching a Snapchat Spotlight link and showing the video preview",
      },
      {
        title: "Save the MP4",
        body: "Choose the quality offered and save. The file goes to your phone's downloads or Photos, or your computer's download folder.",
        imageAlt: "The download options for a Spotlight video, with the best quality selected",
      },
    ],
    sections: [
      {
        h2: "Why the watermark disappears",
        paragraphs: [
          "Snapchat renders a separate, watermarked copy of each Spotlight video for sharing outside the app. The original clip still exists alongside it. Frenzsave reads the public Spotlight page, finds the original and gives you that file, so nothing is cropped, blurred or painted over to hide a logo.",
          "Because it is the original, the video's length, framing and sound are exactly as posted. If a creator added their own text or stickers, those are part of their video and stay in it.",
        ],
      },
      {
        h2: "Using Spotlight clips well",
        paragraphs: [
          "People save Spotlight videos to study what works — pacing, hooks, captions — to keep their own posts backed up, or to watch something offline later. If you plan to use someone else's clip in your own content, ask them first and credit them; the clean file makes good references, not free material.",
          "If you post to Spotlight yourself, saving your own clips here is a quick way to keep a full-quality archive, since Snapchat does not make it easy to export what you have published.",
        ],
      },
    ],
    features: [
      { id: "no-watermark", title: "Clean Spotlight files", body: "Frenzsave fetches the original clip, not the watermarked share copy." },
      { id: "hd", title: "As posted", body: "Resolution, length and sound match the video the creator uploaded." },
      { id: "free", title: "Free", body: "No subscription needed to save Spotlight videos; your first one needs no account at all." },
      { id: "devices", title: "Any device", body: "Works in Safari on iPhone, Chrome on Android and any desktop browser." },
    ],
    faqs: [
      { q: "How do I download a Snapchat Spotlight video without the watermark?", a: "Copy the Spotlight link, paste it into Frenzsave and download. Frenzsave fetches the original clip rather than Snapchat's watermarked share copy, so the logo is not there to begin with." },
      { q: "Is the downloaded Spotlight video in HD?", a: "You get the resolution the creator uploaded. Most Spotlight videos are vertical HD, and Frenzsave does not shrink them." },
      { q: "Can I save Spotlight videos on iPhone?", a: "Yes. Use Safari, paste the link and download; Safari lets you save the video to Photos or to Files." },
      { q: "Does it work for private snaps?", a: "No — only public Spotlight videos and public Stories have links Frenzsave can read." },
      { q: "Why won't a Spotlight link work?", a: "The video may have been removed by its creator or by Snapchat, or the link may be a short link that did not copy completely. Open it in a browser first to check it still plays." },
    ],
    related: ["save-snapchat-stories", "tiktok-downloader-no-watermark", "instagram-reels-downloader", "save-videos-for-clipping"],
    updated: "2026-11-28",
  },
];
