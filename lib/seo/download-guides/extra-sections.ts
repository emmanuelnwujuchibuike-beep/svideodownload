/*
  More of each guide's own copy — sections added after the first draft measured short (2026-11-28): the four rebuilt
  platform pages had 1,000+ words before and must not shrink (a thinner page loses what it ranked for), and every guide
  should be substantial. Kept per slug and merged by index.ts; written for its page alone, like the rest.
*/
export const EXTRA_SECTIONS: Record<string, { h2: string; paragraphs: string[] }[]> = {
  "save-snapchat-spotlight": [
    {
      h2: "If the link won't load",
      paragraphs: [
        "Spotlight links copied from the app are often short links that redirect to the full page. If the paste box says it can't read one, open the link in your browser first; once the Spotlight page loads, copy the full address from the bar and paste that instead. A video that has been taken down shows nothing in the browser either — then there is no file left to save.",
      ],
    },
  ],
  "tiktok-downloader-no-watermark": [
    {
      h2: "Saving on iPhone, Android and a computer",
      paragraphs: [
        "On iPhone, use Safari: after you tap Download, Safari asks whether to view or download the file, and the download arrow at the top of the screen lets you save it to Photos or Files. On Android, Chrome puts the MP4 in your Downloads folder and it appears in Gallery or Google Photos. On a computer the file lands in your browser's download folder, ready for any editor.",
      ],
    },
  ],
  "download-multiple-tiktok-videos": [
    {
      h2: "Single links that hold several files",
      paragraphs: [
        "Not every TikTok link is one video. A photo post can carry a dozen pictures, and some posts mix photos with short Live Photo clips. When one of those links is in your batch, each picture or clip is listed as its own item, so a three-link batch can easily give you more than three files — all named and ready to sort.",
      ],
    },
  ],
  "save-tiktok-photos": [
    {
      h2: "Saving the pictures on your phone",
      paragraphs: [
        "On iPhone, open this page in Safari, paste the link and save each picture; Safari offers Save to Photos so the images land straight in your camera roll. On Android, Chrome saves them to Downloads, where Gallery and Google Photos pick them up. If you are saving a long slideshow, saving the pictures in order keeps them in the same sequence as the post.",
        "On a computer the images download to your browser's download folder at full size, which makes them easy to drop into a design tool or a presentation.",
      ],
    },
  ],
  "save-instagram-stories": [
    {
      h2: "Saving Stories on iPhone and Android",
      paragraphs: [
        "On iPhone, use Safari: once the Story's file is ready, Safari's download arrow lets you put a video in Photos or keep it in Files. On Android, Chrome saves to the Downloads folder and the Story shows up in Gallery. Either way the file is a normal photo or MP4 you can trim, share or back up like anything else on your phone.",
        "If you save several Stories from the same person, save them while they are still up — they expire one by one, 24 hours after each was posted, not all at once.",
      ],
    },
  ],
  "instagram-reels-downloader": [
    {
      h2: "Saving Reels on iPhone, Android and desktop",
      paragraphs: [
        "On iPhone, Safari handles the download: tap Download, then the download arrow, and save the Reel to Photos or the Files app. On Android, Chrome saves Reels to the Downloads folder, and they appear in Gallery and Google Photos. On a computer they save to your browser's download folder.",
        "Reels are vertical, so they play best on a phone or in a vertical video editor. If you want a smaller file for sharing, pick a lower quality when more than one is offered.",
      ],
    },
    {
      h2: "When a Reel link doesn't work",
      paragraphs: [
        "Check three things: the account is public, the Reel hasn't been deleted, and the link was copied in full (it should contain /reel/ or /p/). Reels in someone's Close Friends list or shared only in direct messages have no public link at all. If the Reel plays in a browser while you're logged out of Instagram, Frenzsave can almost always read it.",
      ],
    },
  ],
  "facebook-reels-downloader": [
    {
      h2: "Finding a video's link on Facebook",
      paragraphs: [
        "Reels have a Share button with Copy link. For videos in your feed, tap the three dots on the post or the Share button and look for Copy link. On a computer, clicking the video's timestamp opens the video on its own page; the address in your browser bar is the link to paste. Links that start with fb.watch work too.",
        "If you only see a Share to Feed option, the post may be shared with friends only — and then it isn't public, so it can't be saved.",
      ],
    },
    {
      h2: "Saving on your phone or computer",
      paragraphs: [
        "On iPhone, use Safari: tap Download, then the download arrow, and save the video to Photos or Files. On Android, Chrome puts it in Downloads, where Gallery finds it. On a computer it lands in your browser's download folder, ready to watch offline, edit or archive.",
      ],
    },
  ],
  "twitter-video-downloader": [
    {
      h2: "Which quality to pick",
      paragraphs: [
        "The highest resolution listed is the sharpest and the largest. For watching on a phone, a 720p version looks nearly identical and takes far less space; for editing, cropping or showing on a big screen, take the top one. X lists only what the uploader's video was converted to, so an old or phone-recorded clip may top out below HD.",
      ],
    },
    {
      h2: "Saving on iPhone, Android and desktop",
      paragraphs: [
        "On iPhone, open this page in Safari, download the video and use Safari's download arrow to save it to Photos or Files. On Android, Chrome saves to Downloads and the video appears in your gallery. On a computer the MP4 goes to your browser's download folder.",
        "X links come in a few shapes — x.com, twitter.com and mobile.twitter.com — and all of them work, as long as the address contains the post's /status/ number.",
      ],
    },
  ],
  "pinterest-video-downloader": [
    {
      h2: "Saving pins on your phone",
      paragraphs: [
        "On iPhone, use Safari: paste the pin link, tap Download and save the video to Photos or the image to your camera roll. On Android, Chrome saves files to Downloads, and they show up in Gallery. If you copy the link from the Pinterest app, it is usually a short pin.it address — paste it as it is; Frenzsave follows it to the pin.",
      ],
    },
    {
      h2: "Saving from boards and searches",
      paragraphs: [
        "Every pin has its own link, even inside a board or a search result. Open the pin you want first, then copy its link from the share menu — copying the board's address gives Frenzsave the board, not the pin. To save several pins, collect their links and paste them into Batch download, three at a time on a free account.",
        "Some pins link out to another website rather than holding the video themselves. If a pin only shows a picture and a website button, the video lives on that site, not on Pinterest.",
      ],
    },
  ],
  "telegram-video-downloader": [
    {
      h2: "Finding the link to a post",
      paragraphs: [
        "On a phone, long-press the post in the channel and choose Copy Post Link; the link looks like t.me/channelname/1234. On Telegram Desktop, right-click the post and choose Copy Post Link. If the option is missing, the channel is private — public channels always offer it. You can also open t.me/channelname in a browser to see the channel's public posts and copy a post's address from there.",
      ],
    },
    {
      h2: "Saving on iPhone, Android and a computer",
      paragraphs: [
        "On Android, Chrome saves the MP4 to Downloads, and it appears in Gallery alongside your other videos — unlike Telegram's cache. On iPhone, open this page in Safari, download, then save the video to Photos from Safari's download list. On a computer the file goes to your browser's download folder.",
        "Long videos take longer to prepare and download, so keep the page open until the file finishes.",
      ],
    },
  ],
  "youtube-shorts-downloader": [
    {
      h2: "Downloading your own long videos to clip",
      paragraphs: [
        "The same Studio route works for your full-length uploads: Content, the three-dot menu on the video, Download. Clipping Shorts from your own long videos is one of the most reliable ways to grow a channel — you own every frame, and the vertical cut can link back to the full video with YouTube's related-video option.",
      ],
    },
  ],
  "record-screen-video-and-audio": [
    {
      h2: "Free tools worth knowing",
      paragraphs: [
        "OBS Studio is free, runs on Windows, Mac and Linux, and records the screen, a window or a single app with separate audio tracks for system sound and microphone — the most flexible option if you record often. ShareX on Windows is lighter and good for quick captures. On phones the built-in recorders are enough for most people; third-party recorders rarely add anything but ads.",
      ],
    },
  ],
  "save-videos-for-clipping": [
    {
      h2: "Choosing sources that clip well",
      paragraphs: [
        "The best sources have a clear moment in the first seconds, clean audio and a subject near the centre of the frame — that last part matters when a widescreen video has to become a vertical clip. Higher-resolution sources survive the crop; a 720p widescreen video cropped to vertical leaves you with a narrow, soft frame.",
        "Save more than you need. Collecting a dozen candidates and cutting the best three is faster than going back for more sources halfway through an edit.",
      ],
    },
  ],
};
