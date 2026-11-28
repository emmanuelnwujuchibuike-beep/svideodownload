import type { DownloadGuide } from "./types";

/*
  Instagram (server/extractors/instagram.ts, apify-instagram.ts): Reels, photo posts, carousels and public Stories.
  Facebook (facebook.ts): public Watch, video, Reel and photo posts, SD and HD.
  X (twitter.ts): the tweet's MP4 variants (several qualities); GIFs are MP4 underneath.
  Pinterest (pinterest.ts): video pins (Idea Pins included) and image pins.
  Telegram (telegram.ts): PUBLIC channel posts via t.me links; free accounts are capped at 200 MB per file
  (lib/downloads/size-cap.ts), Pro and Business are not.
*/
export const PLATFORM_GUIDES: DownloadGuide[] = [
  {
    slug: "save-instagram-stories",
    kind: "tool",
    platform: "instagram",
    name: "Save Instagram Stories",
    title: "Save Instagram Stories Without Screen Recording",
    description: "Save public Instagram Stories as the original photo or video — no screen recording, no reply bar, full sound. Paste the Story link into Frenzsave.",
    h1: "Save Instagram Stories Without Screen Recording",
    sub: "Keep a public Story's photo or video exactly as it was posted.",
    intro: [
      "Instagram Stories vanish after a day, and the usual way to keep one — recording your screen while it plays — captures the reply bar, the progress line and the profile name along with it. Frenzsave fetches the Story's own file instead: a clean photo or an MP4 with its sound, from a public account's Story link.",
      "Copy the link from the Story (or from the account's story page on instagram.com), paste it above and save. Only public accounts' Stories can be saved; private accounts and Close Friends Stories are not reachable.",
    ],
    whyNot: {
      lead: "A screen recording of a Story is a picture of your phone, not of the Story.",
      points: [
        { title: "The reply bar and header stay in", body: "The profile name, the progress line at the top and the message box at the bottom all get recorded." },
        { title: "Stickers you tap open over it", body: "One wrong tap on a poll, link or mention opens a sheet in the middle of your recording." },
        { title: "The next Story starts", body: "Stories advance automatically, so recordings run into the next one or cut off early." },
        { title: "Audio is unreliable", body: "If your phone is on silent the recording may have no sound at all." },
        { title: "It looks worse", body: "Recording re-compresses the video, and a screenshot of a photo Story is limited to your screen size." },
      ],
    },
    steps: [
      {
        title: "Copy the Story link",
        body: "On a public account's Story, tap the three dots or the share icon and choose Copy link. On a computer, copy the address of the account's Story page.",
        imageAlt: "An Instagram Story's menu with Copy link highlighted",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Paste the link into the box above and tap Download.",
        imageAlt: "An Instagram Story link pasted into the Frenzsave box",
      },
      {
        title: "Save the photo or video",
        body: "Photo Stories save as images; video Stories as MP4 with sound. Save to Photos, Files or your downloads folder.",
        imageAlt: "An Instagram Story ready to save as an MP4 file",
      },
    ],
    sections: [
      {
        h2: "Public Stories only",
        paragraphs: [
          "Frenzsave can only see what Instagram shows publicly. A Story from a public account can be saved while it is live; a private account's Stories, Close Friends Stories and anything in your direct messages cannot. That is deliberate — those were shared with a chosen audience.",
          "Stories expire after 24 hours. If a link no longer works, the Story has probably expired or the account has gone private.",
        ],
      },
      {
        h2: "What you get",
        paragraphs: [
          "Video Stories save as MP4 with the original audio and without Instagram's interface drawn over them. Photo Stories save as the image Instagram stored, which is usually sharper than a screenshot. Text, stickers and music the person added to their Story are part of the post itself, so they stay.",
          "Saving your own Stories this way is also an easy backup — Instagram's archive keeps them, but downloading a clean copy to your phone is quicker here.",
        ],
      },
    ],
    features: [
      { id: "stories", title: "Public Stories", body: "Photo and video Stories from public accounts." },
      { id: "hd", title: "The original file", body: "Not a recording — the image or MP4 Instagram serves." },
      { id: "no-watermark", title: "No overlays", body: "No reply bar, progress line or Frenzsave mark on the file." },
      { id: "free", title: "Free", body: "Your first save needs no account; then a free account keeps you going." },
      { id: "devices", title: "Any device", body: "Works in the browser on iPhone, Android and desktop." },
    ],
    faqs: [
      { q: "Can I save an Instagram Story without screen recording?", a: "Yes, if the account is public. Copy the Story's link, paste it into Frenzsave and save the photo or MP4 directly." },
      { q: "Can I save Stories from a private account?", a: "No. Private accounts and Close Friends Stories are only visible to the people they were shared with, so Frenzsave cannot reach them." },
      { q: "Does the Story keep its music and sound?", a: "Video Stories save with their audio as posted." },
      { q: "Why does my Story link fail?", a: "The Story may have expired (they last 24 hours), the account may be private, or the link may be incomplete. Check it opens in a browser while logged out." },
      { q: "Can I save Reels the same way?", a: "Yes — our Instagram Reels guide covers saving Reels and posts." },
    ],
    related: ["instagram-reels-downloader", "save-snapchat-stories", "facebook-reels-downloader", "save-tiktok-photos"],
    updated: "2026-11-28",
  },
  {
    slug: "instagram-reels-downloader",
    kind: "tool",
    platform: "instagram",
    name: "Instagram Reels",
    title: "Download Instagram Reels Without Watermark",
    description: "Download Instagram Reels, video posts and carousels as clean MP4 files with sound. Paste the Reel link into Frenzsave — free, no app needed.",
    h1: "Download Instagram Reels Without Watermark",
    sub: "Reels, video posts and carousels — saved clean, with sound.",
    intro: [
      "Instagram lets you download some of your own Reels, but saving someone else's usually means a screen recording or a copy with their username stamped on it. Frenzsave fetches the Reel's video file itself, from its public link, so you get the clean MP4 with its audio.",
      "It also handles regular video posts and carousels — the posts you swipe through — and lists every photo and video in a carousel so you can save each one. Paste any public Instagram post or Reel link above to start.",
    ],
    whyNot: {
      lead: "Recording a Reel off your screen gives you Instagram's buttons and a blurrier video.",
      points: [
        { title: "Buttons and captions in the frame", body: "The like, comment and share buttons, the audio label and the caption all end up in the recording." },
        { title: "Lower quality", body: "A recording compresses the video again, so fast cuts and on-screen text lose detail." },
        { title: "Sound problems", body: "Recordings can pick up silence on mute, or a notification sound in the middle of the clip." },
        { title: "Loops and cut-offs", body: "Reels replay instantly, so it is hard to record from the first frame to the last." },
        { title: "Carousels need many screenshots", body: "Each slide needs its own capture, cropped by hand." },
      ],
    },
    steps: [
      {
        title: "Copy the Reel link",
        body: "Tap the share (paper plane) icon on the Reel and choose Copy link. On instagram.com, copy the post's address.",
        imageAlt: "An Instagram Reel's share menu with Copy link highlighted",
      },
      {
        title: "Paste it in the box above",
        body: "Paste the link and tap Download. Frenzsave reads the Reel or post.",
        imageAlt: "An Instagram Reel link in the Frenzsave paste box",
      },
      {
        title: "Save the MP4",
        body: "Save the video, or each photo and video if it's a carousel. Files keep their sound and original shape.",
        imageAlt: "A downloaded Instagram Reel shown as a clean MP4 file",
      },
    ],
    sections: [
      {
        h2: "Reels, posts and carousels",
        paragraphs: [
          "A Reel saves as a single vertical MP4. A normal video post saves the same way in its own aspect ratio. A carousel is listed item by item — photos as images, videos as MP4 — so you can keep the one slide you wanted instead of the whole post.",
          "Everything comes from public posts. If a Reel belongs to a private account you are not allowed to see without following, Frenzsave cannot fetch it.",
        ],
      },
      {
        h2: "About the watermark",
        paragraphs: [
          "Instagram does not burn a logo into Reels while you watch them; the username stamp appears on copies made through Instagram's own download option. Fetching the Reel's file directly avoids that stamp, and Frenzsave never adds a mark of its own.",
          "If you plan to share a Reel you saved, credit the creator. Saving for offline viewing, reference or your own backups is what this is for.",
        ],
      },
    ],
    features: [
      { id: "no-watermark", title: "Clean Reels", body: "No username stamp and no Frenzsave watermark." },
      { id: "hd", title: "Original quality", body: "The Reel's own video file, with its audio." },
      { id: "photos", title: "Carousels item by item", body: "Every photo and video in a carousel listed separately." },
      { id: "bulk", title: "Batch download", body: "Save up to three links at once for free, six with Pro." },
      { id: "free", title: "Free", body: "No subscription needed to save Reels." },
      { id: "devices", title: "iPhone, Android, PC", body: "Works in any modern browser." },
    ],
    faqs: [
      { q: "How do I download an Instagram Reel without a watermark?", a: "Copy the Reel's link, paste it into Frenzsave and download. You get the Reel's own video file, which has no username stamp." },
      { q: "Can I download Reels from private accounts?", a: "No — only public Reels and posts can be saved." },
      { q: "Can I save one photo from a carousel?", a: "Yes. Carousels are listed item by item, so you can save just the slide you want." },
      { q: "Does the Reel keep its audio?", a: "Yes, the MP4 includes the Reel's sound." },
      { q: "Do I need to log in to Instagram?", a: "No. Frenzsave only needs the public link." },
      { q: "Where are Reels saved on iPhone?", a: "Safari lets you save the video to Photos or to the Files app's Downloads folder." },
    ],
    related: ["save-instagram-stories", "facebook-reels-downloader", "tiktok-downloader-no-watermark", "youtube-shorts-downloader"],
    updated: "2026-11-28",
  },
  {
    slug: "facebook-reels-downloader",
    kind: "tool",
    platform: "facebook",
    name: "Facebook Reels & Videos",
    title: "Save Facebook Reels & Videos in HD",
    description: "Save public Facebook Reels, Watch videos and video posts in HD with sound. Paste the link into Frenzsave and download the MP4 — free, no app.",
    h1: "Save Facebook Reels & Videos",
    sub: "Public Reels, Watch videos and video posts, saved as HD MP4.",
    intro: [
      "Facebook has no download button for most videos, and its Save option only bookmarks them inside Facebook. Frenzsave saves the actual file: paste the link to a public Reel, a Watch video or a video post, and download it as an MP4 with sound, in HD when Facebook has an HD version.",
      "It is useful for keeping a recipe, a tutorial or a family video someone posted publicly, or for archiving videos your own Page published.",
    ],
    whyNot: {
      lead: "Facebook's own Save button doesn't save anything to your phone, and recording the screen has its own problems.",
      points: [
        { title: "Saved isn't downloaded", body: "Facebook's Save keeps a link inside the app — the video can still be deleted or made private." },
        { title: "Recordings include the feed", body: "Reactions, comments sliding in and the app's controls are captured over the video." },
        { title: "Quality drops", body: "Facebook often streams at low quality on mobile data, and a recording keeps that low quality." },
        { title: "Long videos are painful", body: "Recording a ten-minute video means ten minutes of keeping your screen on and untouched." },
        { title: "Calls and alerts interrupt", body: "Any notification or call stops or spoils the recording." },
      ],
    },
    steps: [
      {
        title: "Copy the video's link",
        body: "Tap Share on the Reel or video and choose Copy link. On a computer, copy the video page's address.",
        imageAlt: "Facebook's share menu on a Reel with Copy link highlighted",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Paste the link in the box above and tap Download.",
        imageAlt: "A Facebook video link pasted into the Frenzsave download box",
      },
      {
        title: "Choose HD and save",
        body: "Pick HD when it's offered (or SD for a smaller file) and save the MP4.",
        imageAlt: "Frenzsave offering HD and SD versions of a Facebook video",
      },
    ],
    sections: [
      {
        h2: "Which Facebook videos work",
        paragraphs: [
          "Anything posted publicly: Reels, videos in Facebook Watch, video posts on public Pages and public profiles, and videos in public groups when the post itself is visible without logging in. Videos shared to friends only, in private groups or in Messenger are not available to Frenzsave.",
          "Facebook publishes most videos in SD and HD. When both exist, Frenzsave shows both, so you can choose quality or a smaller file.",
        ],
      },
      {
        h2: "Keeping long videos",
        paragraphs: [
          "Longer Facebook videos make big files. On a free account, a single file can be up to 200 MB; Pro has no size cap. If a video is larger than your limit, the SD version is often well within it.",
          "On a phone, saving over Wi-Fi is faster and spares your data plan.",
        ],
      },
    ],
    features: [
      { id: "hd", title: "HD when available", body: "Choose HD or SD for each video." },
      { id: "free", title: "Free", body: "Files up to 200 MB on a free account; no cap on Pro." },
      { id: "bulk", title: "Batch download", body: "Save up to three links in one go for free." },
      { id: "no-watermark", title: "Nothing added", body: "Frenzsave never adds a watermark to the file." },
      { id: "devices", title: "iPhone, Android, PC", body: "Runs in the browser — no app needed." },
    ],
    faqs: [
      { q: "How do I save a Facebook Reel to my phone?", a: "Copy the Reel's link, paste it into Frenzsave and download the MP4. It saves to your phone's downloads or Photos." },
      { q: "Can I download Facebook videos in HD?", a: "Yes, when Facebook has an HD version — Frenzsave lists HD and SD so you can choose." },
      { q: "Can I save videos from private groups or friends-only posts?", a: "No. Only public videos are available." },
      { q: "Is there a size limit?", a: "Free accounts can save files up to 200 MB each. Pro has no size limit." },
      { q: "Does Facebook's Save button download the video?", a: "No — it only bookmarks it inside Facebook. To keep the file, save it with Frenzsave." },
    ],
    related: ["instagram-reels-downloader", "twitter-video-downloader", "telegram-video-downloader", "save-instagram-stories"],
    updated: "2026-11-28",
  },
  {
    slug: "twitter-video-downloader",
    kind: "tool",
    platform: "twitter",
    name: "X (Twitter) Videos",
    title: "Download X (Twitter) Videos in HD",
    description: "Download videos and GIFs from X (Twitter) in HD. Paste the post link into Frenzsave, choose the quality and save the MP4 — free on any device.",
    h1: "Download X (Twitter) Videos in HD",
    sub: "Pick the quality you want from the post's own video files.",
    intro: [
      "X stores each video at several qualities, from small mobile versions up to HD, and plays whichever suits your connection — which is why a screen recording often looks worse than the post. Frenzsave reads the post and shows the qualities X actually has, so you can save the sharpest one.",
      "Paste the link to any public post with a video or GIF. GIFs on X are short MP4 videos under the hood, so they save as MP4 too.",
    ],
    whyNot: {
      lead: "On X, what you see while scrolling is rarely the best version of the video.",
      points: [
        { title: "You record the low-quality stream", body: "X often plays a reduced-quality version on mobile; recording captures that, not the HD file." },
        { title: "The timeline gets in", body: "Replies, the post text and the app's controls end up in the frame." },
        { title: "Autoplay is muted", body: "Videos in the timeline start silent, so recordings often miss the sound." },
        { title: "GIFs loop forever", body: "Getting one clean loop of a GIF from a recording takes trimming." },
        { title: "It takes longer", body: "Recording runs at real time; a link takes seconds." },
      ],
    },
    steps: [
      {
        title: "Copy the post link",
        body: "Tap Share on the post and choose Copy link. On the web, copy the post's address (it contains /status/).",
        imageAlt: "An X post's share menu with Copy link highlighted",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Paste the link above and tap Download.",
        imageAlt: "An X post link pasted into the Frenzsave download box",
      },
      {
        title: "Choose a quality and save",
        body: "Frenzsave lists the qualities X has for the video. Choose the highest for the sharpest file, or a lower one to save space.",
        imageAlt: "A list of video qualities from an X post, with HD selected",
      },
    ],
    sections: [
      {
        h2: "Videos, GIFs and quality options",
        paragraphs: [
          "X keeps every uploaded video in several versions. Frenzsave shows the ones the post has, labelled by resolution, so you are never guessing. A GIF is a silent MP4 loop on X, and it saves as exactly that.",
          "Posts with more than one video list each separately. Only public posts work; protected accounts and posts in private communities can't be read.",
        ],
      },
      {
        h2: "Saving threads and replies",
        paragraphs: [
          "Every post in a thread has its own link, including replies. To save a video from the middle of a thread, open that post first and copy its link rather than the thread's opening post.",
          "If a video was removed for copyright or the account was suspended, the file is gone from X and can no longer be saved.",
        ],
      },
    ],
    features: [
      { id: "hd", title: "Choose the quality", body: "Every resolution X stores for the video, up to HD." },
      { id: "no-watermark", title: "No watermark", body: "The post's own file — no logo and no Frenzsave mark." },
      { id: "bulk", title: "Several posts at once", body: "Batch up to three links for free." },
      { id: "free", title: "Free", body: "Save X videos on a free account." },
      { id: "devices", title: "Any device", body: "iPhone, Android and desktop browsers." },
    ],
    faqs: [
      { q: "How do I download a video from X (Twitter)?", a: "Copy the post's link, paste it into Frenzsave and download. Choose the highest quality listed for the sharpest file." },
      { q: "Can I download X videos in HD?", a: "Yes, when the uploader posted in HD — Frenzsave lists every quality X stores for that video." },
      { q: "Can I save GIFs from X?", a: "Yes. GIFs on X are short MP4 loops, and they save as MP4." },
      { q: "Does it work for protected accounts?", a: "No. Only public posts can be saved." },
      { q: "Why is there no sound?", a: "GIFs have no sound by design. For videos, the saved file has the post's audio — if the original was silent, so is the file." },
    ],
    related: ["telegram-video-downloader", "facebook-reels-downloader", "instagram-reels-downloader", "save-videos-for-clipping"],
    updated: "2026-11-28",
  },
  {
    slug: "pinterest-video-downloader",
    kind: "tool",
    platform: "pinterest",
    name: "Pinterest Video Pins",
    title: "Download Pinterest Video Pins",
    description: "Save Pinterest video pins and Idea Pins as MP4, or image pins at full size. Paste the pin link into Frenzsave and download — free, no account needed.",
    h1: "Download Pinterest Video Pins",
    sub: "Save video pins as MP4 — and image pins at full size.",
    intro: [
      "Pinterest lets you save pins to boards, but those boards live inside Pinterest. If you want the actual video — for a project, a presentation or offline inspiration — Frenzsave downloads it. Paste the pin's link and save the MP4, including Idea Pins and short video pins.",
      "Image pins work too: you get the picture at the size Pinterest stores it, not a cropped screenshot of the pin.",
    ],
    whyNot: {
      lead: "Saving to a board isn't saving to your device — and recording a pin has the usual problems.",
      points: [
        { title: "Boards aren't downloads", body: "A pin saved to a board disappears if the pinner deletes it." },
        { title: "The pin page clutters the recording", body: "Buttons, the pinner's name and related pins sit around and over the video." },
        { title: "Videos loop and autoplay silently", body: "Recordings start mid-loop and often have no sound." },
        { title: "Quality depends on your screen", body: "A recording or screenshot is limited to your screen, not the original upload." },
        { title: "Image pins get cropped", body: "Tall pins are cut off in a single screenshot." },
      ],
    },
    steps: [
      {
        title: "Copy the pin's link",
        body: "Open the pin, tap the share icon and choose Copy link. pin.it short links work as well as full pinterest.com links.",
        imageAlt: "A Pinterest video pin with the share menu and Copy link highlighted",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Paste the link in the box above and tap Download.",
        imageAlt: "A Pinterest pin link pasted into the Frenzsave box",
      },
      {
        title: "Save the video or image",
        body: "Video pins save as MP4; image pins save as the full-size picture.",
        imageAlt: "A Pinterest video pin ready to save as an MP4",
      },
    ],
    sections: [
      {
        h2: "Video pins, Idea Pins and images",
        paragraphs: [
          "Pinterest serves most videos to browsers through its app shell, which is why a simple page grab often finds only the cover image. Frenzsave looks for the pin's real video first and falls back to the image only when the pin is a picture, so a video pin comes back as a video.",
          "Image pins save at the size Pinterest has them, which is usually larger and sharper than what fits on your screen.",
        ],
      },
      {
        h2: "Using what you save",
        paragraphs: [
          "Pins are often other people's work — photographers, designers, cooks. Keep them for inspiration and personal reference, and link back to the creator if you share them.",
        ],
      },
    ],
    features: [
      { id: "hd", title: "Original size", body: "The pin's own video or image file, not a screenshot." },
      { id: "photos", title: "Image pins too", body: "Pictures save at full size." },
      { id: "free", title: "Free", body: "No subscription needed." },
      { id: "no-watermark", title: "No added watermark", body: "Frenzsave never stamps the file." },
      { id: "devices", title: "Every device", body: "Works in the browser on phones and computers." },
    ],
    faqs: [
      { q: "How do I download a Pinterest video?", a: "Copy the pin's link (pin.it links work), paste it into Frenzsave and download the MP4." },
      { q: "Can I download Idea Pins?", a: "Yes — Idea Pins with video save as MP4." },
      { q: "Can I save image pins at full size?", a: "Yes. Image pins save at the resolution Pinterest stores, not screen size." },
      { q: "Why did I get an image instead of a video?", a: "That pin is a picture, or its video was removed. Open the pin in a browser to check it still plays." },
      { q: "Do I need a Pinterest account?", a: "No, only the link to a public pin." },
    ],
    related: ["save-tiktok-photos", "instagram-reels-downloader", "save-videos-for-clipping", "twitter-video-downloader"],
    updated: "2026-11-28",
  },
  {
    slug: "telegram-video-downloader",
    kind: "tool",
    platform: "telegram",
    name: "Telegram Videos",
    title: "Save Telegram Videos to Your Gallery",
    description: "Save videos from public Telegram channels straight to your gallery or downloads. Paste the t.me post link into Frenzsave — no Telegram app needed.",
    h1: "Save Telegram Videos to Your Gallery",
    sub: "From a public channel's t.me link to your phone's gallery.",
    intro: [
      "Telegram keeps downloaded videos inside its own cache, which is why a video you watched in a channel often isn't in your gallery or your files when you go looking. Frenzsave saves the video as a normal MP4 you can find, share and keep: paste the link to a post in a public channel and download it.",
      "You don't need Telegram installed on the device you save to — only the post's t.me link. Private channels, groups and chats are not reachable.",
    ],
    whyNot: {
      lead: "Telegram's in-app download and a screen recording both leave you hunting for the file.",
      points: [
        { title: "Cached isn't saved", body: "Telegram's cache can be cleared at any time, and the video goes with it." },
        { title: "Long videos make recording impractical", body: "Channel videos can run for many minutes; recording them ties up your phone the whole time." },
        { title: "Recordings lose quality", body: "Compression and screen size limit the result." },
        { title: "The chat is in the frame", body: "The channel header, the post text and your keyboard can appear in a recording." },
        { title: "Interruptions ruin it", body: "A message notification or call during a long recording spoils the file." },
      ],
    },
    steps: [
      {
        title: "Copy the post link",
        body: "In the public channel, long-press the video post and choose Copy Post Link. It looks like t.me/channelname/1234.",
        imageAlt: "A Telegram channel post menu with Copy Post Link highlighted",
      },
      {
        title: "Paste it into Frenzsave",
        body: "Paste the t.me link above and tap Download.",
        imageAlt: "A t.me link pasted into the Frenzsave download box",
      },
      {
        title: "Save it to your gallery",
        body: "Download the MP4. On Android it lands in Downloads and shows in your gallery; on iPhone, save it to Photos from Safari.",
        imageAlt: "A Telegram video saved as an MP4 in a phone's gallery",
      },
    ],
    sections: [
      {
        h2: "Public channels only",
        paragraphs: [
          "Telegram shows public channel posts on the open web through t.me links, and that is what Frenzsave reads. Posts in private channels, groups, secret chats and personal messages are not on the web, so they cannot be saved here — and they are private for a reason.",
          "If a post has several videos or photos, each is listed so you can save them individually.",
        ],
      },
      {
        h2: "Big files",
        paragraphs: [
          "Telegram videos can be large. A free Frenzsave account can save files up to 200 MB each; Pro and Business accounts have no size cap. Saving over Wi-Fi is faster and won't eat your data plan.",
        ],
      },
    ],
    features: [
      { id: "hd", title: "The original file", body: "The channel's uploaded video, not a recording." },
      { id: "free", title: "Free up to 200 MB", body: "Free accounts save files up to 200 MB; Pro has no cap." },
      { id: "photos", title: "Photos as well", body: "Image posts in public channels save too." },
      { id: "no-watermark", title: "No watermark", body: "Frenzsave never adds a mark." },
      { id: "devices", title: "No Telegram app needed", body: "Any browser on iPhone, Android or a computer." },
    ],
    faqs: [
      { q: "How do I save a Telegram video to my gallery?", a: "Copy the post link from a public channel (t.me/channel/1234), paste it into Frenzsave and download. The MP4 appears in your downloads or gallery." },
      { q: "Can I save videos from private channels or chats?", a: "No. Only public channel posts are available on the web." },
      { q: "Is there a file size limit?", a: "Free accounts can save files up to 200 MB each. Pro and Business have no cap." },
      { q: "Do I need Telegram installed?", a: "No — just the post's t.me link." },
      { q: "Why does Telegram's downloaded video not show in my gallery?", a: "Telegram stores it in its own cache. Saving through Frenzsave gives you a normal MP4 file in your downloads." },
    ],
    related: ["twitter-video-downloader", "facebook-reels-downloader", "save-videos-for-clipping", "instagram-reels-downloader"],
    updated: "2026-11-28",
  },
];
