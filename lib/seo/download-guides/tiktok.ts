import type { DownloadGuide } from "./types";

/*
  TikTok: server/extractors/tiktok.ts fetches the clean (watermark-free) play file, photo posts and slideshows (each
  image separately; a "Live Photo" frame comes back as its video), and TikTok Stories. Batches: lib/downloads/multi-link
  — free: 3 links per batch, 2 batches a day after a short reward ad; Pro: 6 links, no daily limit, no ads.
*/
export const TIKTOK_GUIDES: DownloadGuide[] = [
  {
    slug: "tiktok-downloader-no-watermark",
    kind: "tool",
    platform: "tiktok",
    name: "TikTok Without Watermark",
    title: "Download TikTok Videos Without Watermark",
    description: "Save TikTok videos without the bouncing logo or username. Paste a link, get a clean HD MP4 — free on iPhone, Android and PC with Frenzsave.",
    h1: "Download TikTok Videos Without Watermark",
    sub: "No bouncing logo, no username stamp — just the clean MP4.",
    intro: [
      "When you save a TikTok through the app, TikTok adds its logo and the creator's handle and moves them around the frame so they are hard to crop out. Frenzsave skips that version entirely and fetches the clean video file TikTok streams in the app, so what you save is the clip without anything painted on it.",
      "Copy the video's link, paste it above and download. It works for any public TikTok — your own posts, a tutorial you want to keep offline, or a trend you want to study frame by frame.",
    ],
    whyNot: {
      lead: "Screen recording a TikTok gets rid of nothing — it just adds more to remove.",
      points: [
        { title: "The watermark is still there", body: "Recording your screen captures the same logo and username the in-app save adds, plus the app's buttons around them." },
        { title: "Captions and buttons cover the video", body: "Likes, comments, the share arrow and the caption sit on top of the frame in a recording." },
        { title: "Sharpness is lost", body: "A screen capture is a second compression of an already-compressed video, so detail and text go soft." },
        { title: "The loop gets in the way", body: "TikToks replay automatically, so recordings rarely start and end cleanly." },
        { title: "It's slower than a link", body: "Recording, trimming and cropping takes minutes; pasting a link takes seconds." },
      ],
    },
    steps: [
      {
        title: "Copy the TikTok link",
        body: "Tap Share on the video and choose Copy link. On a computer, copy the address of the video page on tiktok.com.",
        imageAlt: "TikTok's share sheet with the Copy link button highlighted",
      },
      {
        title: "Paste it above",
        body: "Tap Paste in the Frenzsave box at the top of this page, then Download.",
        imageAlt: "A TikTok link pasted into the Frenzsave download box",
      },
      {
        title: "Save the clean MP4",
        body: "Pick the quality you want and save. The file has no TikTok logo and no username overlay.",
        imageAlt: "A TikTok video ready to save as an MP4 without a watermark",
      },
    ],
    sections: [
      {
        h2: "Where the watermark comes from",
        paragraphs: [
          "TikTok keeps two versions of each video. The one you scroll past in the app is clean. The one TikTok generates when you tap Save video has the logo and the creator's handle drawn into the pixels, and it jumps between corners partway through. Frenzsave asks for the first version, which is why there is nothing to blur or crop afterwards.",
          "Because the file is the original stream, its sound is the post's sound — the original audio or the track the creator chose — at the quality TikTok serves it.",
        ],
      },
      {
        h2: "What people use clean TikToks for",
        paragraphs: [
          "Creators back up their own uploads without a watermark so they can repost them elsewhere. Editors save references to study a transition. Teachers keep a how-to video for a class that has no data connection. In every case the clean file is easier to work with — no corner to crop, no handle to blur.",
          "If the video is someone else's, keep it for personal use or ask before reposting, and credit them when you do. Removing the watermark is about a clean file, not about hiding where a video came from.",
        ],
      },
    ],
    features: [
      { id: "no-watermark", title: "No TikTok watermark", body: "You get the clean stream, not the logo-stamped save copy." },
      { id: "hd", title: "HD where TikTok has it", body: "Frenzsave offers the highest quality TikTok serves for that video." },
      { id: "bulk", title: "Several at once", body: "Paste up to three TikTok links in one batch for free (six with Pro)." },
      { id: "free", title: "Free", body: "Your first download needs no account; after that a free account keeps you going." },
      { id: "devices", title: "iPhone, Android and PC", body: "Runs in your browser — nothing to install." },
    ],
    faqs: [
      { q: "How do I download a TikTok without the watermark?", a: "Copy the video's link from TikTok, paste it into Frenzsave and download. Frenzsave fetches the clean version TikTok streams in the app, so there is no logo or username on it." },
      { q: "Is the quality the same as the original?", a: "Yes — it is the file TikTok serves, in the best quality available for that video, not a recording of your screen." },
      { q: "Does it keep the sound?", a: "Yes. The MP4 includes the video's original audio or the sound the creator used." },
      { q: "Can I download private TikTok videos?", a: "No. Only videos that anyone can watch without following the account can be saved." },
      { q: "Do I need the TikTok app?", a: "No. You only need the video's link; Frenzsave works in any browser on iPhone, Android or a computer." },
      { q: "Can I save TikTok photo slideshows too?", a: "Yes — see our guide to saving TikTok photo posts, where each picture saves on its own." },
    ],
    related: ["download-multiple-tiktok-videos", "save-tiktok-photos", "instagram-reels-downloader", "save-snapchat-spotlight", "clip-gta-5-gameplay"],
    updated: "2026-11-28",
  },
  {
    slug: "download-multiple-tiktok-videos",
    kind: "tool",
    platform: "tiktok",
    name: "Multiple TikTok Videos",
    title: "How to Save Multiple TikTok Videos at Once",
    description: "Save several TikTok videos in one go with Frenzsave's batch download — up to three links free, six with Pro. No watermark, no screen recording.",
    h1: "How to Save Multiple TikTok Videos at Once",
    sub: "Queue several links in one batch instead of saving videos one by one.",
    intro: [
      "Saving TikToks one at a time is fine for a single video. When you are collecting references for an edit, backing up a series you posted, or grabbing every part of a multi-part tutorial, it gets tedious fast. Frenzsave's Batch download takes several links together and saves them in one pass.",
      "A free account can batch up to three links at a time, twice a day, after a short ad. Pro raises that to six links per batch with no daily limit and no ads. Each video still comes without the TikTok watermark.",
    ],
    whyNot: {
      lead: "Screen recording a run of TikToks means one long, messy file instead of separate clean videos.",
      points: [
        { title: "Everything ends up in one recording", body: "You have to cut each video out of a long capture, and the cuts are never exact." },
        { title: "Scrolling is recorded too", body: "Every swipe between videos, every pause and every accidental tap becomes part of the footage." },
        { title: "The quality is lower", body: "Long recordings are compressed hard, which shows in fast motion and small text." },
        { title: "Watermarks and buttons remain", body: "Each clip still carries the app's interface and TikTok's logo." },
        { title: "Sound bleeds between clips", body: "The audio of the next video starts before you can stop, so clips overlap." },
      ],
    },
    steps: [
      {
        title: "Collect the links",
        body: "Copy the link of each TikTok you want — Share, then Copy link — and keep them in your notes or clipboard history.",
        imageAlt: "Several TikTok video links collected in a notes app",
      },
      {
        title: "Open Batch download",
        body: "Tap Batch download under the paste box on this page and paste one link per field. Free accounts get three fields per batch; Pro gets six.",
        imageAlt: "Frenzsave's Batch download panel with three TikTok links pasted in",
      },
      {
        title: "Save them together",
        body: "Start the batch. Frenzsave fetches each video and you save them all, each as its own clean MP4.",
        imageAlt: "A completed batch of TikTok downloads, each saved as a separate file",
      },
    ],
    sections: [
      {
        h2: "How the batch limits work",
        paragraphs: [
          "Batches exist to save you repetition, not to scrape whole accounts. On a free account a batch holds up to three links and you can run two batches a day; a short reward ad plays before each batch starts. Pro accounts get six links per batch, as many batches as they need, and no ads.",
          "A single TikTok link can contain more than one file — a photo slideshow, for example — and those items come through the batch too, each saved on its own.",
        ],
      },
      {
        h2: "Tips for collecting a lot of videos",
        paragraphs: [
          "Keep links in one place as you browse: a notes page, a pinned chat with yourself or your clipboard history. When you have a handful, open Batch download and paste them in one go. Naming the saved files as soon as they land on your phone saves sorting later.",
          "If a link fails inside a batch, the others still save. The usual causes are a video that was deleted, made private, or a link that was copied only partly.",
        ],
      },
    ],
    features: [
      { id: "bulk", title: "Batch download", body: "Three links per batch for free, six with Pro — each saved as its own file." },
      { id: "no-watermark", title: "Clean files", body: "Every video in the batch comes without the TikTok logo or username." },
      { id: "hd", title: "Best available quality", body: "Each clip saves in the highest quality TikTok serves for it." },
      { id: "free", title: "Free tier included", body: "Two free batches a day on a free account; Pro removes the limit and the ads." },
      { id: "devices", title: "Phone or computer", body: "Batches run in the browser on iPhone, Android and desktop." },
    ],
    faqs: [
      { q: "Can I download several TikTok videos at once?", a: "Yes. Use Batch download under the paste box: paste up to three links on a free account or six on Pro, and save them together." },
      { q: "How many batches can I run per day for free?", a: "Two batches a day on a free account, each after a short reward ad. Pro has no daily batch limit and no ads." },
      { q: "Can I download every video from a TikTok profile?", a: "No. Frenzsave saves the videos you choose by link; it does not download whole accounts." },
      { q: "Do batch downloads have a watermark?", a: "No — each TikTok in a batch is the clean version without TikTok's logo or username." },
      { q: "What happens if one link in the batch fails?", a: "The rest of the batch still saves. Check the failed link opens in a browser; deleted or private videos cannot be fetched." },
    ],
    related: ["tiktok-downloader-no-watermark", "save-tiktok-photos", "save-videos-for-clipping", "youtube-shorts-downloader"],
    updated: "2026-11-28",
  },
  {
    slug: "save-tiktok-photos",
    kind: "tool",
    platform: "tiktok",
    name: "TikTok Photos & Slideshows",
    title: "Save TikTok Photo Slideshows & Pictures",
    description: "Save every picture from a TikTok photo slideshow as its own image — no screenshots, no cropping. Paste the post link into Frenzsave, free.",
    h1: "Save TikTok Photo Slideshows & Pictures",
    sub: "Every image in a photo post, saved separately and at full size.",
    intro: [
      "TikTok photo posts — the swipeable slideshows with music — are awkward to keep. Screenshots catch the caption, the dots and the buttons, and you have to swipe and capture each picture by hand. Frenzsave reads the post and lists every image in it, so you can save each one cleanly, at the size TikTok stores it.",
      "Paste the photo post's link above. Each picture appears as its own item; save the ones you want, or all of them. If a slide is a Live Photo, it comes through as its short video.",
    ],
    whyNot: {
      lead: "Screenshotting a slideshow is the most common way to save one — and the worst.",
      points: [
        { title: "Screenshots crop and clutter", body: "The caption, the page dots and the side buttons are captured over the picture." },
        { title: "They are smaller than the original", body: "A screenshot is limited to your screen's size and shape, while the photo itself may be larger." },
        { title: "Slides move on", body: "Slideshows auto-advance with the music, so you end up swiping back to catch each image." },
        { title: "Recording loses the stills", body: "Screen recording a slideshow turns sharp photos into a compressed video." },
        { title: "Live Photos flatten", body: "A screenshot of a Live Photo keeps one frame and none of the motion." },
      ],
    },
    steps: [
      {
        title: "Copy the photo post's link",
        body: "On the slideshow, tap Share and Copy link.",
        imageAlt: "A TikTok photo slideshow with the share menu showing Copy link",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Paste the link in the box at the top of this page and tap Download.",
        imageAlt: "The Frenzsave paste box with a TikTok photo post link",
      },
      {
        title: "Save each picture",
        body: "Every image in the post is listed separately. Save individual pictures or all of them; Live Photo slides save as short videos.",
        imageAlt: "A grid of images from one TikTok slideshow, each with a save option",
      },
    ],
    sections: [
      {
        h2: "Photos, slideshows and Live Photos",
        paragraphs: [
          "A TikTok photo post is a set of still images played as a slideshow. Frenzsave treats each image as its own file, so a ten-picture post becomes ten images you can save individually. Some posts mix in Live Photos — a still with a moment of motion — and those slides come through as the short video they really are.",
          "The music playing over a slideshow belongs to the post, not to the pictures, so the images save without sound. If you want the clip with its music, save the post as a video from TikTok instead.",
        ],
      },
      {
        h2: "Keeping the images useful",
        paragraphs: [
          "Saved at full size, the pictures work as wallpapers, references or mood-board material without the blur of a screenshot. They are someone's photos, though — use them for yourself, and ask the creator before sharing them anywhere as your own.",
        ],
      },
    ],
    features: [
      { id: "photos", title: "Every picture separately", body: "Each image in the slideshow saves as its own file." },
      { id: "hd", title: "Full size", body: "Images save at the size TikTok stores them, not the size of your screen." },
      { id: "no-watermark", title: "Nothing on top", body: "No caption, dots or buttons over the picture, and no Frenzsave mark." },
      { id: "free", title: "Free", body: "Save photo posts on a free account." },
      { id: "devices", title: "Works everywhere", body: "iPhone, Android and desktop browsers." },
    ],
    faqs: [
      { q: "How do I save pictures from a TikTok slideshow?", a: "Copy the photo post's link, paste it into Frenzsave and download. Every image in the slideshow is listed so you can save each one on its own." },
      { q: "Are the images full quality?", a: "Yes — they are the files TikTok stores for the post, not screenshots, so they are not limited to your screen's size." },
      { q: "Does the slideshow music save too?", a: "The images save without sound, because the music belongs to the post. Live Photo slides save as short videos." },
      { q: "Can I save just one picture from the post?", a: "Yes. Each image has its own save option, so pick only the ones you want." },
      { q: "Do I need a TikTok account?", a: "No — just the link to a public photo post." },
    ],
    related: ["tiktok-downloader-no-watermark", "download-multiple-tiktok-videos", "pinterest-video-downloader", "save-instagram-stories"],
    updated: "2026-11-28",
  },
];
