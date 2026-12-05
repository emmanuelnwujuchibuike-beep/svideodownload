import type { KeywordGroup, KeywordPage } from "@/lib/subsites/keyword-pages";

/**
 * download.frenzsave.com's keyword pages (lib/subsites/keyword-pages.ts), each with the REAL paste box in its hero
 * (features/download-site/keyword-page.tsx). Only what the downloader does (lib/platforms.ts, the extractors and
 * lib/download-site/site.test.ts are the authority):
 *   · public links from TikTok, Instagram, Snapchat, Facebook, X, Pinterest, Threads, Reddit, Vimeo, LinkedIn, Telegram
 *     and other sites the extractor handles; never private or paid content, and never YouTube (the how-to guides say so);
 *   · video, image and audio files where the source offers them; no watermark where the platform serves a clean file
 *     (TikTok, Instagram, X and Threads — `watermarkFree`), the original otherwise;
 *   · a guest's FIRST download needs no account, the next asks them to sign in (never claim otherwise —
 *     lib/seo/no-login-claim.test.ts reads this file); free accounts have limits, the batch box takes a few links.
 */

export const DOWNLOAD_KEYWORD_GROUPS: readonly KeywordGroup[] = [
  { id: "device", title: "On your device", lead: "Save videos on iPhone, Android, PC and Mac." },
  { id: "format", title: "Formats and quality", lead: "MP4, audio, photos and the best quality available." },
  { id: "use", title: "For what you need", lead: "Offline viewing, status updates, editing and more." },
  { id: "help", title: "Help", lead: "Where files go, why a link fails and what's allowed." },
];

const D = (p: KeywordPage) => p;

export const DOWNLOAD_KEYWORD_PAGES: readonly KeywordPage[] = [
  /* ── on your device ── */
  D({
    slug: "download-videos-on-iphone",
    group: "device",
    keyword: "download videos on iPhone",
    title: "Download videos on iPhone — save to Photos from a link",
    description: "How to download videos on iPhone from a TikTok, Instagram, X or Facebook link: paste it in Safari, save the file, and keep it in Photos.",
    h1: "Download videos on your iPhone",
    lead: "Paste a link in Safari, save the file, and move it to Photos — no app to install.",
    why: [
      "The downloader runs in Safari, so there's nothing to install from the App Store.",
      "Saved files land in the Files app; from there, Share → Save Video puts them in Photos.",
    ],
    tips: ["Copy the link from the app's Share menu.", "Keep Safari open until the file finishes.", "Add Frenzsave to your home screen for one-tap access."],
    faq: [
      { q: "Where does the video go on iPhone?", a: "Into Downloads in the Files app. Open it and tap Share, then Save Video to move it to Photos." },
      { q: "Does it work on older iPhones?", a: "It works in Safari on any iPhone that runs a current version of iOS." },
    ],
  }),
  D({
    slug: "download-videos-on-android",
    group: "device",
    keyword: "download videos on Android",
    title: "Download videos on Android — save from any link in Chrome",
    description: "Download videos on Android from a public link: paste it in Chrome, choose the quality, and find the file in Downloads or your gallery.",
    h1: "Download videos on Android",
    lead: "Paste a link in Chrome, choose the quality and the file lands in Downloads.",
    why: [
      "It works in Chrome on any Android phone — no Play Store app or extra permissions.",
      "Files open in your gallery and in any video player.",
    ],
    tips: ["Share → Copy link in the app.", "Long-press the box to paste.", "Install Frenzsave to the home screen from Chrome."],
    faq: [
      { q: "Where are downloaded videos on Android?", a: "In the Downloads folder, and usually in your gallery." },
      { q: "Do I need to install an app?", a: "No. It runs in the browser." },
    ],
  }),
  D({
    slug: "download-videos-on-pc",
    group: "device",
    keyword: "download videos on PC",
    title: "Download videos on PC — Windows, in any browser",
    description: "Download videos on a Windows PC from TikTok, Instagram, X, Facebook and more: paste the link in Chrome, Edge or Firefox and save the file.",
    h1: "Download videos on your PC",
    lead: "Paste the link in Chrome, Edge or Firefox and save the file to your computer.",
    why: [
      "No software to install, so nothing runs in the background on your PC.",
      "The file goes to your browser's Downloads folder, ready to play or edit.",
    ],
    tips: ["Copy the address from the browser bar or the Share menu.", "Choose the highest quality for editing.", "Rename files as you save them."],
    faq: [
      { q: "Which browsers work?", a: "Current Chrome, Edge, Firefox and other modern browsers." },
      { q: "Can I download several at once?", a: "Yes, with the batch download box." },
    ],
  }),
  D({
    slug: "download-videos-on-mac",
    group: "device",
    keyword: "download videos on Mac",
    title: "Download videos on Mac — in Safari or Chrome",
    description: "Download videos on a Mac from public links: paste into Safari or Chrome, save the MP4, and open it in QuickTime or your editor.",
    h1: "Download videos on your Mac",
    lead: "Paste the link in Safari or Chrome and save an MP4 to your Downloads folder.",
    why: [
      "Nothing to install — it runs in the browser.",
      "Saved MP4s open in QuickTime, Photos, iMovie or Final Cut.",
    ],
    tips: ["Drag the file into your editor straight from Downloads.", "Use the highest quality available for editing.", "Keep only content you have the right to use."],
    faq: [
      { q: "Where does the file go?", a: "Your Downloads folder, unless your browser asks." },
      { q: "Does it work on Apple silicon Macs?", a: "Yes — it runs in the browser." },
    ],
  }),
  D({
    slug: "download-videos-on-ipad",
    group: "device",
    keyword: "download videos on iPad",
    title: "Download videos on iPad — save from a link in Safari",
    description: "Download videos on iPad from TikTok, Instagram, X and more: paste the link in Safari, save it to Files, then to Photos.",
    h1: "Download videos on your iPad",
    lead: "Paste the link in Safari, save the file to Files, and move it to Photos.",
    why: [
      "The bigger screen makes choosing quality and checking the preview easy.",
      "Files go to the Files app, where you can keep or share them.",
    ],
    tips: ["Use Split View with the app you copy from.", "Save to Photos for editing apps.", "Stay on Wi-Fi for big files."],
    faq: [
      { q: "Where does it save on iPad?", a: "In Downloads in the Files app." },
      { q: "Can I use it in Split View?", a: "Yes. Copy in one app, paste in Safari." },
    ],
  }),
  D({
    slug: "save-videos-to-camera-roll",
    group: "device",
    keyword: "save videos to camera roll",
    title: "Save videos to your camera roll — iPhone and Android",
    description: "How to save a downloaded video to your camera roll or gallery on iPhone and Android, step by step, after downloading it from a link.",
    h1: "Save videos to your camera roll",
    lead: "Download from a link, then put the video in Photos or your gallery.",
    why: [
      "On iPhone, files land in Files first — Share → Save Video moves them to Photos.",
      "On Android, downloads usually appear in the gallery on their own.",
    ],
    tips: ["Check Files → Downloads on iPhone.", "Refresh the gallery on Android if it's missing.", "Rename before saving to find it later."],
    faq: [
      { q: "Why isn't it in Photos on my iPhone?", a: "Safari saves to Files. Open it there and choose Save Video." },
      { q: "Why isn't it in my Android gallery?", a: "Open your Downloads folder; some galleries take a moment to refresh." },
    ],
  }),
  D({
    slug: "video-downloader-for-chromebook",
    group: "device",
    keyword: "video downloader for Chromebook",
    title: "Video downloader for Chromebook — no extension needed",
    description: "Download videos on a Chromebook from public links without installing an extension: paste the link in Chrome and save the file.",
    h1: "A video downloader for Chromebook",
    lead: "Paste the link in Chrome — no extension, no Linux, no Android app.",
    why: [
      "Extensions can read every page you visit; a website can't.",
      "Files go to the Downloads folder in the Files app.",
    ],
    tips: ["Copy the link from the address bar.", "Use the batch box for several links.", "Move files to Google Drive to free space."],
    faq: [
      { q: "Do I need an extension?", a: "No. It works in a normal Chrome tab." },
      { q: "Where are the files?", a: "In Files, Downloads." },
    ],
  }),

  /* ── formats and quality ── */
  D({
    slug: "mp4-video-downloader",
    group: "format",
    keyword: "MP4 video downloader",
    title: "MP4 video downloader — save videos as MP4 files",
    description: "Save videos as MP4 from TikTok, Instagram, X, Facebook and more. MP4 plays on every phone, computer and editor.",
    h1: "Save videos as MP4",
    lead: "Most videos save as MP4 — the format every phone, computer and editor plays.",
    why: [
      "MP4 plays everywhere, from WhatsApp to video editors.",
      "Where a platform offers several qualities, you choose before saving.",
    ],
    tips: ["Pick the highest quality for editing.", "Pick a smaller one to save space.", "Keep the original file name if you need the source later."],
    faq: [
      { q: "Is every file MP4?", a: "Videos usually save as MP4; some sources offer other formats, shown before you save." },
      { q: "Can I convert to another format?", a: "Use any video converter after downloading." },
    ],
  }),
  D({
    slug: "hd-video-downloader",
    group: "format",
    keyword: "HD video downloader",
    title: "HD video downloader — the best quality the source offers",
    description: "Download videos in HD when the source has it. The downloader lists every quality the platform offers, so you can choose the best one.",
    h1: "Download videos in HD",
    lead: "You see every quality the platform offers and choose the one you want.",
    why: [
      "Quality depends on what was uploaded — the downloader never invents resolution.",
      "Saving the original file keeps the quality a screen recording would lose.",
    ],
    tips: ["Choose the top quality for editing.", "Check the size before saving on mobile data.", "Original uploads in low quality stay low quality."],
    faq: [
      { q: "Why is there no HD option?", a: "The source didn't offer HD for that video." },
      { q: "Does a bigger file mean better quality?", a: "Usually — a higher resolution makes a bigger file. Pick the size that suits your device." },
    ],
  }),
  D({
    slug: "download-audio-from-video",
    group: "format",
    keyword: "download audio from video",
    title: "Download audio from a video link — save the sound",
    description: "Save just the audio from a video link when the source offers it: speeches, podcasts clips and your own recordings, as an audio file.",
    h1: "Download the audio from a video",
    lead: "When the source offers an audio track, save the sound on its own.",
    why: [
      "Audio files are smaller than videos, so they're quick to save and share.",
      "Useful for listening offline to talks, lessons or your own recordings.",
    ],
    tips: ["Choose the audio option in the format list.", "Only save music you have the right to use.", "Rename the file to find it later."],
    faq: [
      { q: "Is audio always available?", a: "Only when the source offers it; the options appear with each link." },
      { q: "Can I download copyrighted music?", a: "Only save what you have the right to use." },
    ],
  }),
  D({
    slug: "video-downloader-without-watermark",
    group: "format",
    keyword: "video downloader without watermark",
    title: "Video downloader without watermark — which platforms",
    description: "Which videos save without a watermark: TikTok, Instagram, X and Threads serve clean files. Other platforms save the original as published.",
    h1: "Videos without a watermark — honestly",
    lead: "TikTok, Instagram, X and Threads serve a clean file. Other platforms save the original as published.",
    why: [
      "The downloader saves the file the platform serves; where that file is clean, so is yours.",
      "Frenzsave never removes watermarks that are burned into a video.",
    ],
    tips: ["Credit the creator when you repost.", "Use the TikTok no-watermark guide for details.", "Repost only with the creator's permission."],
    faq: [
      { q: "Can you remove a watermark from any video?", a: "No. Only platforms that serve a clean file give one." },
      { q: "Is removing watermarks allowed?", a: "Respect the creator's rights and the platform's terms." },
    ],
  }),
  D({
    slug: "photo-downloader",
    group: "format",
    keyword: "photo downloader",
    title: "Photo downloader — save images from a post link",
    description: "Save photos and image posts from public links on TikTok, Instagram, Pinterest and more, in the quality the platform serves.",
    h1: "Save photos from a post link",
    lead: "Paste a link to a public photo post and save the images.",
    why: [
      "Image posts and photo slideshows save as image files.",
      "You get the file the platform serves, not a screenshot.",
    ],
    tips: ["Copy the link to the post, not the profile.", "Carousels may give several images.", "Respect the photographer's rights."],
    faq: [
      { q: "Can I save every photo in a carousel?", a: "When the platform exposes them, each image is listed." },
      { q: "Can I save private photos?", a: "No. Only public posts." },
    ],
  }),
  D({
    slug: "batch-video-downloader",
    group: "format",
    keyword: "batch video downloader",
    title: "Batch video downloader — save several links at once",
    description: "Download several videos at once with the batch box: paste a few links and save them in one go. How many depends on your plan.",
    h1: "Download several videos at once",
    lead: "Paste a few links in the batch box and save them in one go.",
    why: [
      "The batch box sits right under the paste box on every page.",
      "Your plan sets how many links fit — shown on the button itself.",
    ],
    tips: ["Put one link per line.", "Mix platforms if you like.", "Stay on Wi-Fi for big batches."],
    faq: [
      { q: "How many links can I add?", a: "The batch button shows your plan's number." },
      { q: "Can I mix TikTok and Instagram links?", a: "Yes." },
    ],
  }),
  D({
    slug: "download-reels",
    group: "format",
    keyword: "reels downloader",
    title: "Reels downloader — Instagram and Facebook Reels",
    description: "Download Instagram Reels and Facebook Reels from public links. Instagram serves a clean file; Facebook saves the original as published.",
    h1: "Download Reels",
    lead: "Paste a public Instagram or Facebook Reel link and save it.",
    why: [
      "Instagram Reels save without a watermark when Instagram serves a clean file.",
      "Facebook Reels save as published.",
    ],
    tips: ["Copy the link from the Reel's share menu.", "Choose the top quality for reposting your own Reels.", "Credit creators."],
    faq: [
      { q: "Do private Reels work?", a: "No. Only public Reels." },
      { q: "Do I need to log in to Instagram?", a: "No. You never sign in to Instagram here." },
    ],
  }),
  D({
    slug: "story-saver",
    group: "format",
    keyword: "story saver",
    title: "Story saver — save public stories before they disappear",
    description: "Save public Instagram and Snapchat stories from a link before they disappear. Only public stories; private ones never.",
    h1: "Save stories before they disappear",
    lead: "Paste a link to a public story and keep it after it expires.",
    why: [
      "Stories vanish after a day; a saved copy doesn't.",
      "Only public stories can be saved — private accounts stay private.",
    ],
    tips: ["Save it while it's still live.", "Use the Snapchat and Instagram story guides.", "Ask before saving someone else's story."],
    faq: [
      { q: "How long do I have to save a story?", a: "Only while it is live — usually 24 hours after it was posted." },
      { q: "Can I save private stories?", a: "No." },
    ],
  }),

  /* ── for what you need ── */
  D({
    slug: "save-videos-offline",
    group: "use",
    keyword: "save videos for offline viewing",
    title: "Save videos for offline viewing — watch without data",
    description: "Save videos for offline viewing on flights, commutes and places with poor signal. Download once on Wi-Fi, watch anywhere.",
    h1: "Watch videos offline",
    lead: "Download on Wi-Fi once, then watch on the plane, the bus or anywhere without signal.",
    why: [
      "A saved file plays without buffering or data.",
      "Save your own posts as a backup, too.",
    ],
    tips: ["Download before you travel.", "Choose a smaller quality to save space.", "Clear old downloads regularly."],
    faq: [
      { q: "Do saved videos use data to play?", a: "No. Once saved, they play from your device." },
      { q: "Do they expire?", a: "No. The file is yours on your device." },
    ],
  }),
  D({
    slug: "download-videos-for-whatsapp-status",
    group: "use",
    keyword: "videos for WhatsApp status",
    title: "Download videos for WhatsApp status",
    description: "Save a video from a public link and post it as your WhatsApp status, or send it to a chat — in a format WhatsApp plays.",
    h1: "Videos for your WhatsApp status",
    lead: "Save a public video, then post it to your status or send it in a chat.",
    why: [
      "Saved MP4s play in WhatsApp without conversion.",
      "Sending the file avoids friends having to open another app.",
    ],
    tips: ["WhatsApp trims long status videos — choose a short clip.", "Credit the creator.", "Share only what you have the right to share."],
    faq: [
      { q: "Why is my status video cut?", a: "WhatsApp limits status length; trim it or post in parts." },
      { q: "Does the quality drop?", a: "WhatsApp compresses videos when you send them." },
    ],
  }),
  D({
    slug: "save-your-own-videos-backup",
    group: "use",
    keyword: "back up your own videos",
    title: "Back up your own videos from TikTok and Instagram",
    description: "Back up the videos you posted on TikTok, Instagram, X and Facebook: paste each link and keep a copy, in case an account or post disappears.",
    h1: "Back up your own posts",
    lead: "Keep a copy of everything you've posted, in case a post or an account disappears.",
    why: [
      "Platforms can remove posts or accounts; your own copy stays.",
      "Saved files are ready to repost on another platform.",
    ],
    tips: ["Back up after each post.", "Paste several post links at once in the batch box.", "Store copies in the cloud, too."],
    faq: [
      { q: "Can I back up my whole account at once?", a: "Paste post links; the batch box takes several at a time." },
      { q: "Is backing up my own content allowed?", a: "Yes — it's yours." },
    ],
  }),
  D({
    slug: "download-videos-for-editing",
    group: "use",
    keyword: "download videos for editing",
    title: "Download videos for editing — get the best source file",
    description: "Download the highest-quality file a platform offers for editing in CapCut, Premiere, iMovie or DaVinci — for content you have the right to use.",
    h1: "Download videos for editing",
    lead: "Get the best file the platform offers, ready for your editor.",
    why: [
      "A real file is sharper than a screen recording and has the original sound.",
      "MP4 opens in CapCut, Premiere, iMovie and DaVinci Resolve.",
    ],
    tips: ["Choose the top quality.", "Keep a copy of the original.", "Only edit content you have the right to use."],
    faq: [
      { q: "Why not just screen record?", a: "A recording loses quality, adds overlays and can miss the sound." },
      { q: "Which editor works best?", a: "Any editor that opens MP4." },
    ],
  }),
  D({
    slug: "download-tutorial-videos",
    group: "use",
    keyword: "download tutorial videos",
    title: "Download tutorial videos — learn offline",
    description: "Save tutorial and how-to videos from public links to learn offline: recipes, workouts, lessons and DIY, on any device.",
    h1: "Save tutorials to learn offline",
    lead: "Recipes, workouts, lessons and DIY — saved to watch when you need them.",
    why: [
      "A saved tutorial doesn't disappear from your feed.",
      "Pause and replay without buffering.",
    ],
    tips: ["Make a folder per topic.", "Save audio-only for talks.", "Credit teachers when you share."],
    faq: [
      { q: "Can I save a whole series?", a: "Paste each link, or use the batch box." },
      { q: "Can I share them?", a: "Share the original link; respect the creator's rights." },
    ],
  }),
  D({
    slug: "download-funny-videos",
    group: "use",
    keyword: "download funny videos",
    title: "Download funny videos to share with friends",
    description: "Save funny videos and skits from public TikTok, Instagram, X and Facebook links to share in chats — and credit the creator.",
    h1: "Save funny videos to share",
    lead: "Keep the skits and memes you love and send them to friends.",
    why: [
      "A saved file plays in any chat app.",
      "Funny posts get deleted — your copy doesn't.",
    ],
    tips: ["Credit the creator in your message.", "Choose a smaller size for chats.", "Don't repost as your own."],
    faq: [
      { q: "Can I post them on my page?", a: "Only with the creator's permission or where the platform allows it." },
      { q: "Do they keep the sound?", a: "Yes, when the source has it." },
    ],
  }),
  D({
    slug: "download-recipe-videos",
    group: "use",
    keyword: "download recipe videos",
    title: "Download recipe videos — cook along offline",
    description: "Save recipe videos from TikTok, Instagram and Pinterest links to cook along in the kitchen without scrolling back to find them.",
    h1: "Save recipe videos",
    lead: "Keep the recipes you find, ready to cook along in the kitchen.",
    why: [
      "No scrolling back through a feed with floury hands.",
      "Plays offline, even with a weak kitchen signal.",
    ],
    tips: ["Save to a recipes folder.", "Note the ingredients in the file name.", "Credit the cook when you share."],
    faq: [
      { q: "Do Pinterest recipe videos work?", a: "Public Pinterest video pins work." },
      { q: "Can I save the photo pins too?", a: "Image pins save as images where Pinterest serves them." },
    ],
  }),
  D({
    slug: "download-workout-videos",
    group: "use",
    keyword: "download workout videos",
    title: "Download workout videos — train without a signal",
    description: "Save workout videos from public links and train offline at the gym or at home, without buffering or data.",
    h1: "Save workout videos",
    lead: "Keep your favourite routines on your phone and train anywhere.",
    why: [
      "Gyms often have poor signal; a saved video plays anyway.",
      "Build your own playlist of routines.",
    ],
    tips: ["Save a week's routines at once with the batch box.", "Choose a smaller quality for phones.", "Follow the creator for new workouts."],
    faq: [
      { q: "Does it use data at the gym?", a: "No, once saved." },
      { q: "Can I save from Instagram and TikTok?", a: "Yes, public posts." },
    ],
  }),
  D({
    slug: "download-music-videos-clips",
    group: "use",
    keyword: "download dance videos",
    title: "Download dance videos to learn the moves",
    description: "Save dance and choreography videos from public links to learn the moves, slow them down in your player and practise offline.",
    h1: "Save dance videos to learn the moves",
    lead: "Keep the choreography and practise as many times as you need.",
    why: [
      "Your video player can slow the file down and loop it.",
      "Practise offline, anywhere.",
    ],
    tips: ["Mirror the video in an editor if it helps.", "Loop the hard part.", "Credit the choreographer if you post your version."],
    faq: [
      { q: "Can I slow the video down?", a: "Most video players can change speed." },
      { q: "Does the music save too?", a: "Yes, with the video's sound." },
    ],
  }),
  D({
    slug: "save-videos-from-telegram",
    group: "use",
    keyword: "save videos from Telegram",
    title: "Save videos from Telegram public channels",
    description: "Save videos from public Telegram channel posts with a link. Private chats and groups are never accessible.",
    h1: "Save videos from Telegram channels",
    lead: "Paste a public channel post link and save the video.",
    why: [
      "Public channel posts can be saved from their link.",
      "Private chats and private groups are never accessible.",
    ],
    tips: ["Copy the post link from the channel.", "Large files take longer.", "Respect the channel's rights."],
    faq: [
      { q: "Can I save from a private group?", a: "No. Only public channel posts." },
      { q: "Why is it slow?", a: "Telegram videos can be large; they take longer to prepare." },
    ],
  }),

  /* ── help ── */
  D({
    slug: "online-video-downloader",
    group: "help",
    keyword: "online video downloader",
    title: "Online video downloader — paste a link, save the file",
    description: "An online video downloader that runs in your browser: paste a public link from TikTok, Instagram, X, Facebook and more, then save.",
    h1: "An online video downloader",
    lead: "Paste a public link, choose the format and quality, and save — in your browser.",
    why: [
      "Nothing to install and nothing running on your device afterwards.",
      "Works on phones and computers alike.",
    ],
    tips: ["Copy the post link, not the profile link.", "Check the preview before saving.", "Several links? The batch box takes them together."],
    faq: [
      { q: "Which sites work?", a: "TikTok, Instagram, Snapchat, Facebook, X, Pinterest, Threads, Reddit, Vimeo, LinkedIn, Telegram and more." },
      { q: "Do I need an account?", a: "Your first download needs no account; after that you'll be asked to sign in." },
    ],
  }),
  D({
    slug: "free-video-downloader",
    group: "help",
    keyword: "free video downloader",
    title: "Free video downloader — what's free, honestly",
    description: "What's free in Frenzsave's video downloader: your first download needs no account, free accounts keep downloading within their limits, and paid plans go further.",
    h1: "A free video downloader, explained",
    lead: "Your first download needs no account. A free account keeps you going, within its limits.",
    why: [
      "A free account keeps downloading within its limits, shown when you reach them.",
      "Paid plans raise the limits and the batch size.",
    ],
    tips: ["Create a free account to keep downloading.", "Use the batch box to save time.", "Check your plan's limits in the app."],
    faq: [
      { q: "Is it really free?", a: "Yes, within the free account's limits." },
      { q: "Why was I asked to sign in?", a: "After your first download, a free account is needed to continue." },
    ],
  }),
  D({
    slug: "video-downloader-no-app",
    group: "help",
    keyword: "video downloader without app",
    title: "A video downloader without an app — in your browser",
    description: "Download videos without installing an app or extension: the downloader runs in your phone or computer's browser.",
    h1: "No app, no extension",
    lead: "It runs in your browser — nothing to install on your phone or computer.",
    why: [
      "No app store download and no extension reading your pages.",
      "Add it to your home screen if you want it like an app.",
    ],
    tips: ["Bookmark download.frenzsave.com.", "Add it to your home screen.", "Keep your browser up to date."],
    faq: [
      { q: "Is a website safer than an app?", a: "A website can't read your other apps or files." },
      { q: "Can I add it to my home screen?", a: "Yes, from your browser's menu." },
    ],
  }),
  D({
    slug: "where-do-downloaded-videos-go",
    group: "help",
    keyword: "where do downloaded videos go",
    title: "Where do downloaded videos go? Find your files",
    description: "Where downloaded videos go on iPhone, Android, Windows and Mac — and how to move them to Photos or your gallery.",
    h1: "Where did my video go?",
    lead: "Every device keeps downloads in a slightly different place. Here's where to look.",
    why: [
      "iPhone and iPad: Files → Downloads; then Share → Save Video for Photos.",
      "Android: the Downloads folder or the gallery. Windows and Mac: the Downloads folder.",
    ],
    tips: ["Sort Downloads by date.", "Search by the video's title.", "Change your browser's download location if you like."],
    faq: [
      { q: "My iPhone video isn't in Photos.", a: "Open Files → Downloads and save it to Photos from there." },
      { q: "Can I choose where files go on a computer?", a: "Yes, in your browser's download settings." },
    ],
  }),
  D({
    slug: "video-download-not-working",
    group: "help",
    keyword: "video download not working",
    title: "Video download not working? Common causes and fixes",
    description: "Why a video download fails — private posts, removed videos, wrong links, very large files — and what to try next.",
    h1: "Why a download fails, and what to try",
    lead: "Most failures come from the link, not the device. Here's how to tell.",
    why: [
      "Private, deleted or age-restricted posts can't be saved.",
      "Profile links, search pages and shortened links that hide the post won't work — copy the post link.",
    ],
    tips: ["Open the link in a private window to check it's public.", "Copy it again from the Share menu.", "Try again in a minute if the service is busy."],
    faq: [
      { q: "It says the link isn't supported.", a: "Check it's a post link from a supported platform." },
      { q: "It worked yesterday, not today.", a: "Platforms change; try again later, and check the service notice above the box." },
    ],
  }),
  D({
    slug: "is-downloading-videos-legal",
    group: "help",
    keyword: "is downloading videos legal",
    title: "Is downloading videos legal? What you need to know",
    description: "When saving a video is fine and when it isn't: your own content, permission, personal use and platform terms — plain guidance, not legal advice.",
    h1: "Is downloading videos legal?",
    lead: "Saving your own content is fine. For everything else, it depends on rights and the platform's terms.",
    why: [
      "You may always save what you own or have permission to use.",
      "Reposting someone else's work without permission can break copyright and platform rules.",
    ],
    tips: ["Save your own posts freely.", "Ask before reusing others' work.", "Credit creators when you share."],
    faq: [
      { q: "Is this legal advice?", a: "No. For a specific case, ask a lawyer where you live." },
      { q: "What does Frenzsave ask of me?", a: "Only save content you own or have permission to use, and respect the platform's terms." },
    ],
  }),
  D({
    slug: "is-video-downloader-safe",
    group: "help",
    keyword: "is video downloader safe",
    title: "Is this video downloader safe? No installs, no passwords",
    description: "Why Frenzsave's downloader is safe to use: nothing to install, never asks for your social media password, and only public links.",
    h1: "Is it safe?",
    lead: "Nothing to install, and you never give us a social media password.",
    why: [
      "It never asks you to sign in to TikTok, Instagram or any other platform.",
      "No app or extension means nothing stays on your device.",
    ],
    tips: ["Never enter a social media password on a downloader.", "Ignore fake download buttons on other sites.", "Use download.frenzsave.com directly."],
    faq: [
      { q: "Do you need my Instagram password?", a: "No. Never." },
      { q: "Will it install anything?", a: "No. It runs in the browser." },
    ],
  }),
  D({
    slug: "download-private-videos",
    group: "help",
    keyword: "download private videos",
    title: "Can you download private videos? The honest answer",
    description: "Frenzsave can't download private videos, private stories or content behind a login — only public links. Here's why, and what to do instead.",
    h1: "Can you download private videos?",
    lead: "No. Only public links can be saved — and that protects you as much as anyone.",
    why: [
      "Private posts are private by the owner's choice; downloading them would need their login.",
      "If you need a private video, ask the owner to send it to you.",
    ],
    tips: ["Ask the creator for the file.", "Check whether the post is public.", "Save your own private posts from the app itself."],
    faq: [
      { q: "Can I log in to get private videos?", a: "No. We never ask for your social media login." },
      { q: "Why does a public video fail?", a: "See the troubleshooting guide — it may be age-restricted or removed." },
    ],
  }),
  D({
    slug: "how-to-copy-a-video-link",
    group: "help",
    keyword: "how to copy a video link",
    title: "How to copy a video link on TikTok, Instagram, X and more",
    description: "How to copy a video's link on TikTok, Instagram, Facebook, X, Snapchat and Pinterest — the first step to saving it.",
    h1: "How to copy a video link",
    lead: "Every app has a Share button with Copy link. That's all you need.",
    why: [
      "TikTok, Instagram, X and Facebook: tap Share, then Copy link.",
      "On a computer, copy the address from the browser bar while the post is open.",
    ],
    tips: ["Open the post itself, not the profile.", "Avoid copying from inside a chat if it's private.", "Paste straight away."],
    faq: [
      { q: "Where is Copy link on Snapchat?", a: "Open the Spotlight or public story, tap Share, then Copy link." },
      { q: "My link opens a profile — why?", a: "You copied the profile; open the post and copy again." },
    ],
  }),
];
