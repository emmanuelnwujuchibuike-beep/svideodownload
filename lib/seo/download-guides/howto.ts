import type { DownloadGuide } from "./types";

/*
  🔴 HONEST HOW-TO PAGES (owner, 2026-11-28, chosen: "honest how-to guides"). Frenzsave has no YouTube extractor
  (YouTube pages were removed 2026-08-25 for AdSense), no screen recorder and no clip editor. These three pages never say
  it does: they answer the search with the right tools (YouTube's own features, the console / PC / phone recorders) and
  say plainly where Frenzsave fits — saving reference clips from the platforms it does support, in batches.
  `save-videos-for-clipping` is a real tool page: batch download is real (lib/downloads/multi-link).
*/
export const HOWTO_GUIDES: DownloadGuide[] = [
  {
    slug: "youtube-shorts-downloader",
    kind: "howto",
    name: "YouTube Shorts for Clipping",
    title: "Save YouTube Shorts for Clipping",
    description: "How to keep and clip YouTube Shorts the right way: Studio downloads for your own Shorts, Remix for others', and where Frenzsave fits.",
    h1: "How to Save YouTube Shorts for Clipping",
    sub: "The official ways to keep and remix Shorts — and what to use for other platforms.",
    intro: [
      "Frenzsave does not download from YouTube, so this guide will not pretend otherwise. YouTube's terms only allow saving videos through YouTube's own features, and those features cover most of what clippers actually need: downloading your own Shorts, remixing other people's Shorts inside YouTube, and keeping videos offline with Premium.",
      "Below is how each of those works, and where Frenzsave helps — saving reference clips from TikTok, Instagram, Snapchat, X, Facebook, Pinterest and Telegram, which the box above handles.",
    ],
    whyNot: {
      lead: "Screen recording a Short is the workaround people reach for — and it makes a poor clip.",
      points: [
        { title: "The Shorts player is in the shot", body: "The subscribe button, the title, the like column and the progress bar are all recorded over the video." },
        { title: "Quality is reduced", body: "Shorts stream at a quality chosen for your connection, and a recording compresses that again." },
        { title: "Audio may be missing", body: "Some phones record no internal audio unless you turn it on, and others mix in the microphone." },
        { title: "It loops", body: "Shorts replay immediately, so recordings rarely start and end on a clean frame." },
        { title: "It doesn't change the rules", body: "Recording someone's Short doesn't give you rights to reuse it; Remix does, within YouTube." },
      ],
    },
    steps: [
      {
        title: "Your own Shorts: download from YouTube Studio",
        body: "In YouTube Studio on a computer, open Content, find the Short, open the three-dot menu and choose Download. You get your original upload, ready to clip.",
        imageAlt: "YouTube Studio's content list with the Download option on a Short",
      },
      {
        title: "Other people's Shorts: use Remix",
        body: "In the YouTube app, tap Remix on a Short and choose Cut to take up to five seconds of it into your own Short, or Green Screen and Sound to build on it — with the original credited automatically.",
        imageAlt: "The Remix menu on a YouTube Short showing Cut, Green Screen and Sound",
      },
      {
        title: "Clips from other platforms: use Frenzsave",
        body: "For a TikTok, Reel, Spotlight or X video you want to reference, paste its link into the box above and save the clean file.",
        imageAlt: "The Frenzsave paste box saving a TikTok video for a clip",
      },
    ],
    sections: [
      {
        h2: "Why Frenzsave doesn't download YouTube",
        paragraphs: [
          "YouTube's Terms of Service do not allow downloading videos except where YouTube provides a download button or link. Rather than offer a tool that breaks that, Frenzsave leaves YouTube out and points you to YouTube's own options, which are more capable than most people realise.",
          "YouTube Premium adds offline downloads inside the YouTube app. Those stay in the app for viewing — they are not files for editing — so for clipping your own content, YouTube Studio's Download is the route that gives you a real file.",
        ],
      },
      {
        h2: "Clipping Shorts the way YouTube allows",
        paragraphs: [
          "Remix is built for exactly what clippers do: reacting to, cutting from and building on other creators' Shorts. The original creator is credited and linked automatically, and their audio can be reused through the Sound option. If you want longer excerpts of someone else's video, ask them — many creators run clipping programmes and share source files directly.",
          "For your own channel, downloading from Studio and editing in any video editor gives you the full-quality original to cut vertical highlights from.",
        ],
      },
    ],
    features: [
      { id: "no-watermark", title: "Clean clips from TikTok, Reels and Spotlight", body: "For the platforms Frenzsave supports, files come without the in-app watermark." },
      { id: "bulk", title: "Batch download", body: "Collect several reference clips at once — three links free, six with Pro." },
      { id: "hd", title: "Original quality", body: "Saved files are the platform's own upload, not a screen recording." },
      { id: "free", title: "Free", body: "Saving from supported platforms is free on a free account." },
    ],
    faqs: [
      { q: "Can Frenzsave download YouTube Shorts?", a: "No. Frenzsave does not download from YouTube. Use YouTube Studio's Download for your own Shorts and Remix for other people's." },
      { q: "How do I download my own YouTube Shorts?", a: "In YouTube Studio on a computer, go to Content, open the three-dot menu on the Short and choose Download." },
      { q: "How can I clip someone else's Short legally?", a: "Use Remix in the YouTube app: Cut takes up to five seconds into your own Short, and the original is credited automatically. For more, ask the creator." },
      { q: "Do YouTube Premium downloads give me a file?", a: "No. Premium downloads are for offline viewing inside the YouTube app, not files you can edit." },
      { q: "What can I save with Frenzsave for my clips?", a: "Public videos from TikTok, Instagram, Snapchat, X, Facebook, Pinterest and Telegram — paste the link into the box on this page." },
    ],
    related: ["save-videos-for-clipping", "clip-gta-5-gameplay", "tiktok-downloader-no-watermark", "instagram-reels-downloader"],
    updated: "2026-11-28",
  },
  {
    slug: "clip-gta-5-gameplay",
    kind: "howto",
    name: "Clip GTA 5 Gameplay",
    title: "How to Clip GTA 5 Gameplay for TikTok & Shorts",
    description: "Record and clip GTA 5 gameplay on PS5, Xbox and PC, then make it vertical for TikTok and Shorts. Every tool you need, step by step.",
    h1: "How to Clip GTA 5 Gameplay for TikTok & Shorts",
    sub: "Record the moment, cut it vertical, post it — on PlayStation, Xbox or PC.",
    intro: [
      "Clipping GTA 5 is two jobs: capturing the moment while you play, and turning a widescreen recording into a vertical clip that works on TikTok and YouTube Shorts. Your console or PC already has the recording part built in, and GTA 5 itself ships with the Rockstar Editor for cinematic replays. Frenzsave is not a game recorder — where it helps is the research: saving trending GTA clips from TikTok, Reels or X so you can study what gets views.",
      "Here is the whole workflow, from the button that saves the last few minutes to the crop that makes it fit a phone screen.",
    ],
    whyNot: {
      lead: "Filming the TV with your phone or screen recording a stream of your game is the worst version of a clip.",
      points: [
        { title: "Filming the screen looks bad", body: "Glare, moiré lines and a tilted frame make a phone recording of your TV unusable." },
        { title: "Screen recordings of a stream are second-hand", body: "Recording a Twitch or Discord stream of your game doubles the compression and adds the player overlay." },
        { title: "The audio is wrong", body: "A phone picks up the room — controller clicks and voices — instead of the game sound." },
        { title: "You miss the moment", body: "Great GTA moments are unplanned; a recorder that is already running catches them, starting one afterwards doesn't." },
        { title: "Built-in capture is free and better", body: "Your console and graphics card record the game's own frames at full quality." },
      ],
    },
    steps: [
      {
        title: "Capture the moment as it happens",
        body: "PS5: press the Create button and choose Save Recent Gameplay. Xbox: press the Xbox button, then Capture & share and Record what happened. PC: press Windows + Alt + G for the Xbox Game Bar, or use NVIDIA ShadowPlay's Instant Replay or AMD ReLive.",
        imageAlt: "The PS5 Create menu with Save Recent Gameplay selected during GTA 5",
      },
      {
        title: "Use the Rockstar Editor for cinematic shots",
        body: "GTA 5 records replay clips you can re-film from any angle. On PC press F1 to start and save a clip; on consoles start one from the Rockstar Editor options in the Interaction Menu. Open the Rockstar Editor from the pause menu to edit and export.",
        imageAlt: "GTA 5's Rockstar Editor timeline with a clip and camera angles",
      },
      {
        title: "Make it vertical and post",
        body: "Move the clip to your phone or editor, crop to 9:16 with the action centred, add captions, and export at 1080 × 1920. Keep the hook in the first two seconds.",
        imageAlt: "A widescreen GTA 5 clip cropped to a vertical 9:16 frame in a video editor",
      },
    ],
    sections: [
      {
        h2: "Getting the clip off your console",
        paragraphs: [
          "On PS5, clips go to the Media Gallery; you can send them to the PlayStation App on your phone, or copy them to a USB drive. On Xbox, captures upload to the Xbox app on your phone if auto-upload is on. On PC they are already files — ShadowPlay saves to your Videos folder, the Game Bar to Videos › Captures.",
          "Set your capture resolution as high as your console allows before you play; you can always shrink a clip, but you cannot add detail back.",
        ],
      },
      {
        h2: "Cutting widescreen GTA for vertical feeds",
        paragraphs: [
          "A 16:9 game frame loses two thirds of its width when cropped to 9:16, so decide what matters in each shot: the car, the character, the explosion. Many editors let you keyframe the crop to follow the action. Another popular layout keeps the full widescreen clip in the middle with blurred or zoomed copies above and below, which preserves the whole scene.",
          "The Rockstar Editor helps here: re-film the moment with the camera already framed around your character, so the vertical crop barely has to move.",
        ],
      },
      {
        h2: "Where Frenzsave fits",
        paragraphs: [
          "Before you edit, look at what is working. Save a handful of popular GTA clips from TikTok, Instagram Reels or X with Frenzsave — clean, without the in-app watermark — and study their pacing, captions and the length of the hook. Use them as reference only; post your own gameplay.",
        ],
      },
    ],
    features: [
      { id: "bulk", title: "Collect reference clips", body: "Batch-save up to three trending GTA clips at once for free." },
      { id: "no-watermark", title: "Clean references", body: "TikTok, Reels and Spotlight clips save without the in-app watermark." },
      { id: "hd", title: "Original quality", body: "Study the clip as it was uploaded, not a blurry recording." },
      { id: "devices", title: "Phone or PC", body: "Save references wherever you edit." },
    ],
    faqs: [
      { q: "What's the best way to record GTA 5 gameplay?", a: "Use your platform's built-in capture: Save Recent Gameplay on PS5, Record what happened on Xbox, and ShadowPlay, AMD ReLive or the Xbox Game Bar on PC. They record the game's own frames at full quality." },
      { q: "How do I make GTA 5 clips vertical for TikTok?", a: "Crop the 16:9 clip to 9:16 in an editor, centring the action (or keyframing the crop), and export at 1080 × 1920." },
      { q: "Does Frenzsave record gameplay?", a: "No. Frenzsave saves public videos from TikTok, Instagram, Snapchat, X, Facebook, Pinterest and Telegram — useful for reference clips, not for recording your game." },
      { q: "How long should a GTA clip be for Shorts?", a: "Shorts can run up to three minutes and TikTok longer, but most GTA clips that travel are under 30 seconds with the payoff early." },
      { q: "What is the Rockstar Editor?", a: "GTA 5's built-in replay editor. Record a clip in-game, then re-film it with free camera angles, slow motion and effects before exporting." },
    ],
    related: ["record-screen-video-and-audio", "save-videos-for-clipping", "tiktok-downloader-no-watermark", "youtube-shorts-downloader"],
    updated: "2026-11-28",
  },
  {
    slug: "record-screen-video-and-audio",
    kind: "howto",
    name: "Record Screen With Audio",
    title: "Clip Video and Audio From Any Screen",
    description: "Record your screen with sound on iPhone, Android, Windows and Mac using built-in tools — and when to skip recording and save the file instead.",
    h1: "Clip Video and Audio From Any Screen",
    sub: "Built-in recorders on every device, and when a link is the better option.",
    intro: [
      "Sometimes recording the screen is the only option — a video call, an app with no share button, a game, a live moment. Every phone and computer now has a recorder built in, but the sound is where most recordings fail. This guide covers turning on internal audio on each device so your clip has the sound you heard.",
      "And sometimes recording is the wrong tool. If the video is a public post on TikTok, Instagram, Snapchat, X, Facebook, Pinterest or Telegram, paste its link in the box above instead: you get the original file in full quality, without your screen around it. Frenzsave itself doesn't record screens.",
    ],
    whyNot: {
      lead: "When the video already exists online, recording it is the long way round.",
      points: [
        { title: "Recordings are always a copy of a copy", body: "Your screen shows a compressed stream; recording compresses it again." },
        { title: "Everything on screen is captured", body: "Notifications, the status bar, captions and buttons are burned into the clip." },
        { title: "Sound needs settings", body: "Without the right setting, phones record silence or your microphone instead of the video." },
        { title: "It runs at real time", body: "A ten-minute video takes ten minutes to record; a link takes seconds." },
        { title: "Watermarks stay", body: "Recording a watermarked video keeps the watermark; saving the original file often avoids it." },
      ],
    },
    steps: [
      {
        title: "On a phone",
        body: "iPhone: add Screen Recording in Control Center, tap it, and long-press to switch the microphone on or off — the app's own sound records either way. Android 11 and later: open Quick Settings, tap Screen record and choose Device audio.",
        imageAlt: "iPhone Control Center with the screen recording button and microphone toggle",
      },
      {
        title: "On a computer",
        body: "Windows: press Windows + Alt + R in a game or app to record with the Xbox Game Bar, or use the Snipping Tool's record option on Windows 11. Mac: press Shift + Command + 5; to record the Mac's own sound, add an audio tool or use OBS. OBS Studio works on both.",
        imageAlt: "The Windows Xbox Game Bar capture widget recording an app with audio",
      },
      {
        title: "Or skip recording: save the original",
        body: "If the video is a public post on a supported platform, paste its link into the box above and save the actual file.",
        imageAlt: "The Frenzsave paste box saving a public video instead of recording it",
      },
    ],
    sections: [
      {
        h2: "Getting the audio right",
        paragraphs: [
          "Phones separate the device's sound from your microphone. On iPhone, apps' audio records by default unless the app blocks it; the microphone is a separate toggle you'll want off for clean audio. On Android, choose Device audio rather than Microphone in the recorder's options — some apps, such as streaming services, block capture entirely.",
          "On a Mac the built-in recorder captures the microphone, not the computer's own sound; OBS Studio or a virtual audio device solves that. On Windows the Game Bar captures system audio by default.",
        ],
      },
      {
        h2: "Clean recordings",
        paragraphs: [
          "Turn on Do Not Disturb first so notifications don't appear in the clip. Hide the status bar where the device allows it, and record a few seconds either side of the moment so you have room to trim.",
          "Respect what you record: other people's video calls and paid content are not yours to share.",
        ],
      },
    ],
    features: [
      { id: "hd", title: "Better than a recording", body: "For supported platforms, the original file beats any screen capture." },
      { id: "no-watermark", title: "No watermark where it matters", body: "TikTok, Reels and Spotlight save without the in-app watermark." },
      { id: "bulk", title: "Many at once", body: "Batch-save up to three public videos for free." },
      { id: "devices", title: "Every device", body: "Works in the browser on iPhone, Android, Windows and Mac." },
    ],
    faqs: [
      { q: "How do I screen record with sound on iPhone?", a: "Add Screen Recording to Control Center and start it there. The app's sound records automatically; long-press the button to turn the microphone on or off." },
      { q: "How do I record internal audio on Android?", a: "On Android 11 and later, start Screen record from Quick Settings and choose Device audio. Some apps block recording." },
      { q: "How do I record my screen with audio on a Mac?", a: "Shift + Command + 5 records the screen and microphone. To capture the Mac's own sound, use OBS Studio or a virtual audio device." },
      { q: "Does Frenzsave record my screen?", a: "No. Frenzsave saves public videos from TikTok, Instagram, Snapchat, X, Facebook, Pinterest and Telegram by link." },
      { q: "When should I save instead of record?", a: "Whenever the video is a public post on a platform Frenzsave supports — you get the original file, sharper and without your screen's interface." },
    ],
    related: ["clip-gta-5-gameplay", "save-snapchat-stories", "save-instagram-stories", "save-videos-for-clipping"],
    updated: "2026-11-28",
  },
  {
    slug: "save-videos-for-clipping",
    kind: "tool",
    name: "Save Videos for Clipping",
    title: "Save Videos in Bulk for Clipping",
    description: "Collect source videos for clipping in batches — TikTok, Reels, Spotlight, X, Facebook and more — in original quality, without in-app watermarks.",
    h1: "Save Videos in Bulk for Clipping",
    sub: "Gather source clips from several platforms in one batch, in original quality.",
    intro: [
      "Clipping — cutting long videos or other creators' moments into short, captioned posts — starts with collecting source footage, and that is where most of the time goes. Frenzsave's Batch download takes several links from different platforms at once and saves each as its own clean file, ready for your editor.",
      "A free account batches up to three links at a time, twice a day; Pro batches six, with no daily limit and no ads. TikTok, Instagram Reels and Snapchat Spotlight clips come without their in-app watermarks, which saves a cropping step before you start cutting.",
    ],
    whyNot: {
      lead: "Screen recording source footage costs you quality before the edit even begins.",
      points: [
        { title: "Every edit compresses again", body: "A recording is already a re-encode; exporting your clip adds another, and the quality loss shows." },
        { title: "Interfaces end up in your crop", body: "App buttons and captions limit how you can frame the vertical cut." },
        { title: "Watermarks force awkward crops", body: "Recording a watermarked video means cropping around a moving logo." },
        { title: "Audio sync drifts", body: "Long screen recordings can slip out of sync, which ruins lip-sync and beat-matched edits." },
        { title: "It doesn't scale", body: "Recording ten sources means ten real-time recordings." },
      ],
    },
    steps: [
      {
        title: "Collect your source links",
        body: "As you find moments worth clipping, copy each video's link from TikTok, Instagram, Snapchat, X, Facebook, Pinterest or Telegram.",
        imageAlt: "A list of video links from different platforms collected for clipping",
      },
      {
        title: "Batch them in Frenzsave",
        body: "Open Batch download under the paste box above and paste one link per field — three on a free account, six on Pro.",
        imageAlt: "Frenzsave's Batch download panel with links from TikTok, Instagram and X",
      },
      {
        title: "Save, then edit",
        body: "Each video saves as its own file in original quality. Import them into CapCut, Premiere, DaVinci Resolve or your phone's editor and start cutting.",
        imageAlt: "Saved source videos imported into a video editor's media bin",
      },
    ],
    sections: [
      {
        h2: "Only clip what you're allowed to",
        paragraphs: [
          "Most clipping work is done for creators who want it — streamers and podcasters often run clipping programmes and give permission, or share source files themselves. Clipping someone's content without permission and posting it as your own can get your account struck. Save sources you have the rights or permission to use, and credit the original creator.",
        ],
      },
      {
        h2: "A clean clipping workflow",
        paragraphs: [
          "Keep one folder per project and name files as they arrive — the creator and the moment — so you're not scrubbing through untitled downloads later. Save the highest quality offered; a 1080p source gives you room to crop a vertical frame without it looking soft.",
          "Frenzsave saves files; it doesn't edit them. For YouTube sources, see our guide to clipping Shorts the way YouTube allows, since Frenzsave does not download from YouTube.",
        ],
      },
    ],
    features: [
      { id: "bulk", title: "Batch download", body: "Three links per batch for free, six with Pro, each saved separately." },
      { id: "hd", title: "Original quality", body: "The platform's own upload, ready to crop." },
      { id: "no-watermark", title: "No in-app watermarks", body: "TikTok, Reels and Spotlight clips save clean." },
      { id: "free", title: "Free tier", body: "Two free batches a day; Pro removes limits and ads." },
      { id: "devices", title: "Phone or computer", body: "Collect on your phone, edit on your computer, or the other way round." },
    ],
    faqs: [
      { q: "Can I save videos from different platforms in one batch?", a: "Yes. A batch can mix TikTok, Instagram, Snapchat, X, Facebook, Pinterest and Telegram links." },
      { q: "How many videos can I save at once?", a: "Three links per batch on a free account (two batches a day) and six per batch on Pro with no daily limit." },
      { q: "Are the files good enough to edit?", a: "Yes — they are the platforms' original uploads, not screen recordings, so they hold up when you crop and re-export." },
      { q: "Can I save YouTube videos for clipping?", a: "No, Frenzsave does not download from YouTube. See our YouTube Shorts guide for the ways YouTube allows." },
      { q: "Is clipping other people's videos allowed?", a: "Only with permission or under a creator's clipping programme. Credit the original creator and follow each platform's rules." },
    ],
    related: ["download-multiple-tiktok-videos", "clip-gta-5-gameplay", "youtube-shorts-downloader", "twitter-video-downloader", "save-snapchat-spotlight"],
    updated: "2026-11-28",
  },
];
