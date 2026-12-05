import type { Wallpaper } from "@/lib/wallpapers";
import type { KeywordGroup, KeywordPage } from "@/lib/subsites/keyword-pages";

/**
 * wallpapers.frenzsave.com's keyword pages (lib/subsites/keyword-pages.ts). Each page shows the REAL wallpapers that
 * match it — by the library's own categories, by measured shape (portrait for phones, landscape for desktops) and by
 * measured resolution (4K = long edge ≥ 3840, 2K ≥ 2560, HD ≥ 1920, the gallery's own badges) — with the real count.
 * A page whose match is empty says so and links to the gallery; it never pads with unrelated pictures.
 *
 * What the words may claim (lib/seo/wallpapers.ts is the authority): free to download from the Frenzsave gallery,
 * signed in or not; free downloads carry a short rewarded ad and a daily cap, paid plans skip both; personal use only.
 */

export interface WallpaperMatch {
  /** the library's category slugs to include */
  categories?: string[];
  /** words looked for in a wallpaper's name (any one) */
  words?: string[];
  shape?: "phone" | "desktop" | "square";
  /** the measured long edge, in pixels, at least */
  minEdge?: number;
}

export interface WallpaperKeywordPage extends KeywordPage {
  match: WallpaperMatch;
}

const lower = (s: string | null | undefined) => (s ?? "").toLowerCase();
const slugOf = (s: string) => lower(s).trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Pure (the test runs it): the wallpapers a page shows. */
export function matchWallpapers(items: readonly Wallpaper[], m: WallpaperMatch): Wallpaper[] {
  return items.filter((w) => {
    const subject = m.categories || m.words ? (m.categories?.includes(slugOf(w.category)) ?? false) || (m.words?.some((x) => lower(w.name).includes(x)) ?? false) : true;
    if (!subject) return false;
    if (m.shape) {
      if (!w.width || !w.height) return false;
      const r = w.height / w.width;
      if (m.shape === "phone" && r < 1.15) return false;
      if (m.shape === "desktop" && r > 1 / 1.15) return false;
      if (m.shape === "square" && (r >= 1.15 || r <= 1 / 1.15)) return false;
    }
    if (m.minEdge && !(w.width && w.height && Math.max(w.width, w.height) >= m.minEdge)) return false;
    return true;
  });
}

export const WALLPAPERS_KEYWORD_GROUPS: readonly KeywordGroup[] = [
  { id: "device", title: "For your screen", lead: "Shaped and sized for the device you use." },
  { id: "style", title: "By style", lead: "Dark, minimal, abstract, gradient and more." },
  { id: "subject", title: "By subject", lead: "Nature, cities, cars and textures." },
  { id: "combo", title: "Style for your screen", lead: "A style, already shaped for your device." },
  { id: "help", title: "How to", lead: "Setting, choosing and downloading wallpapers." },
];

const W = (p: WallpaperKeywordPage) => p;

export const WALLPAPERS_KEYWORD_PAGES: readonly WallpaperKeywordPage[] = [
  /* ── for your screen ── */
  W({
    slug: "iphone-wallpapers",
    group: "device",
    match: { shape: "phone" },
    keyword: "iPhone wallpapers",
    title: "Free iPhone wallpapers — portrait, full resolution",
    description: "Free iPhone wallpapers in portrait, shaped for the lock screen and home screen. Browse the real library here and download free from the Frenzsave gallery.",
    h1: "Free iPhone wallpapers",
    lead: "Portrait wallpapers shaped for an iPhone lock screen and home screen, from the real library.",
    why: [
      "Every wallpaper here is measured as portrait, so it fills an iPhone screen instead of leaving bars.",
      "Downloads are free from the Frenzsave gallery, signed in or not.",
    ],
    tips: ["Pick a calm area at the top for the clock.", "Use Perspective Zoom off for an exact fit.", "Pair a busy lock screen with a simple home screen."],
    faq: [
      { q: "Will these fit my iPhone?", a: "They are portrait images; iOS lets you move and scale to fit." },
      { q: "How do I set one?", a: "Save it to Photos, open it, tap Share, then Use as Wallpaper." },
    ],
  }),
  W({
    slug: "android-wallpapers",
    group: "device",
    match: { shape: "phone" },
    keyword: "Android wallpapers",
    title: "Free Android wallpapers — HD portrait backgrounds",
    description: "Free Android wallpapers in portrait for Samsung, Pixel, Tecno, Infinix and every Android phone. Download free from the Frenzsave gallery.",
    h1: "Free Android wallpapers",
    lead: "Portrait backgrounds for any Android phone — Samsung, Pixel, Tecno, Infinix and more.",
    why: [
      "Portrait images fill an Android screen without stretching.",
      "Free downloads work in Chrome with no app to install.",
    ],
    tips: ["Long-press the home screen to change wallpaper.", "Choose different images for home and lock.", "Prefer HD or better for sharp results."],
    faq: [
      { q: "How do I set it on Android?", a: "Open the downloaded image in Gallery or Photos and choose Set as wallpaper." },
      { q: "Do I need an account?", a: "No. Downloads work signed out." },
    ],
  }),
  W({
    slug: "samsung-wallpapers",
    group: "device",
    match: { shape: "phone", minEdge: 1920 },
    keyword: "Samsung wallpapers",
    title: "Samsung wallpapers — HD portrait for Galaxy phones",
    description: "HD portrait wallpapers for Samsung Galaxy phones, measured at 1920 pixels or more on the long edge. Free to download from the Frenzsave gallery.",
    h1: "Wallpapers for Samsung Galaxy phones",
    lead: "Portrait wallpapers with a long edge of 1920 pixels or more — sharp on Galaxy screens.",
    why: [
      "Galaxy screens are tall and sharp; these are measured HD or better and portrait.",
      "Set one for the lock screen and another for home in Settings, Wallpaper.",
    ],
    tips: ["Check the resolution badge in the gallery.", "Use dark wallpapers on AMOLED screens.", "Leave space for the camera cut-out."],
    faq: [
      { q: "Are they HD?", a: "Every wallpaper on this page is measured at 1920 pixels or more on its long edge." },
      { q: "Will they work on Galaxy A phones?", a: "Yes — they're portrait images for any Galaxy." },
    ],
  }),
  W({
    slug: "desktop-wallpapers",
    group: "device",
    match: { shape: "desktop" },
    keyword: "desktop wallpapers",
    title: "Free desktop wallpapers — landscape HD backgrounds",
    description: "Free desktop wallpapers in landscape for Windows PCs and Macs. Browse the real library and download free, full resolution, from the Frenzsave gallery.",
    h1: "Free desktop wallpapers",
    lead: "Landscape wallpapers for monitors and laptops, from the real library.",
    why: [
      "Every wallpaper here is measured as landscape, shaped for a monitor.",
      "Full resolution downloads, free from the gallery.",
    ],
    tips: ["Match the resolution to your monitor.", "Keep icons on a quiet part of the image.", "Use a dark image for night work."],
    faq: [
      { q: "How do I set it on Windows?", a: "Right-click the downloaded image and choose Set as desktop background." },
      { q: "How do I set it on a Mac?", a: "Open System Settings, Wallpaper, and add the image." },
    ],
  }),
  W({
    slug: "laptop-wallpapers",
    group: "device",
    match: { shape: "desktop", minEdge: 1920 },
    keyword: "laptop wallpapers",
    title: "Laptop wallpapers — HD landscape backgrounds",
    description: "HD laptop wallpapers in landscape, measured at 1920 pixels or more. Free downloads for Windows laptops and MacBooks from the Frenzsave gallery.",
    h1: "HD wallpapers for your laptop",
    lead: "Landscape, HD or better — sharp on a laptop screen.",
    why: [
      "Measured at 1920 pixels or more across, so they stay sharp on full-HD laptop screens.",
      "Landscape shape means no stretching or bars.",
    ],
    tips: ["Choose low-contrast images behind icons.", "Use 2K or 4K for high-density screens.", "Swap wallpapers with the seasons."],
    faq: [
      { q: "Will they look sharp on a MacBook?", a: "Pick 2K or 4K wallpapers for Retina screens." },
      { q: "Are they free?", a: "Yes, from the gallery." },
    ],
  }),
  W({
    slug: "4k-wallpapers",
    group: "device",
    match: { minEdge: 3840 },
    keyword: "4K wallpapers",
    title: "Free 4K wallpapers — measured, not assumed",
    description: "Free 4K wallpapers with a measured long edge of 3840 pixels or more, for phones, tablets and monitors. Download from the Frenzsave gallery.",
    h1: "Free 4K wallpapers",
    lead: "Only wallpapers measured at 3840 pixels or more on the long edge — real 4K.",
    why: [
      "4K here means measured pixels, the same rule as the gallery's 4K badge.",
      "Big files stay sharp on large and high-density screens.",
    ],
    tips: ["Download over Wi-Fi.", "Use 4K for big monitors and TVs.", "Phones rarely need more than 2K."],
    faq: [
      { q: "How do you know they're 4K?", a: "Their dimensions are measured; 4K means a long edge of at least 3840 pixels." },
      { q: "Will 4K slow my phone?", a: "Your phone scales the image; it may use a little more storage." },
    ],
  }),
  W({
    slug: "2k-wallpapers",
    group: "device",
    match: { minEdge: 2560 },
    keyword: "2K wallpapers",
    title: "2K wallpapers — QHD and sharper",
    description: "Free 2K (QHD) wallpapers measured at 2560 pixels or more on the long edge, for sharp phones and monitors. Download from the Frenzsave gallery.",
    h1: "2K wallpapers",
    lead: "Wallpapers measured at 2560 pixels or more — sharp on QHD phones and monitors.",
    why: [
      "2K follows the gallery's own badge: a long edge of at least 2560 pixels.",
      "A good balance of sharpness and file size.",
    ],
    tips: ["Great for 1440p monitors.", "Ideal for most flagship phones.", "Crop gently if you need to."],
    faq: [
      { q: "Is 2K the same as QHD?", a: "Close enough for wallpapers: 2560 pixels or more on the long edge." },
      { q: "Does this include 4K?", a: "Yes. Anything 2560 pixels or more appears here." },
    ],
  }),
  W({
    slug: "hd-wallpapers",
    group: "device",
    match: { minEdge: 1920 },
    keyword: "HD wallpapers",
    title: "Free HD wallpapers — 1920 pixels and up",
    description: "Free HD wallpapers measured at 1920 pixels or more, for phone, tablet and desktop. Browse here and download free from the Frenzsave gallery.",
    h1: "Free HD wallpapers",
    lead: "Every wallpaper here is measured HD or better: 1920 pixels or more on the long edge.",
    why: [
      "HD is measured, matching the gallery's HD badge.",
      "Free downloads for phones, tablets and computers.",
    ],
    tips: ["HD suits most phones.", "Choose 2K or 4K for big screens.", "Check the shape for your device."],
    faq: [
      { q: "What does HD mean here?", a: "A long edge of at least 1920 pixels." },
      { q: "Can I use them on a TV?", a: "Pick 4K for large TVs." },
    ],
  }),
  W({
    slug: "tablet-wallpapers",
    group: "device",
    match: { shape: "square" },
    keyword: "tablet wallpapers",
    title: "Tablet wallpapers — near-square for iPad and Android tablets",
    description: "Near-square wallpapers that suit iPads and Android tablets in both orientations. Free to download from the Frenzsave gallery.",
    h1: "Wallpapers for tablets",
    lead: "Near-square images suit tablets, which turn between portrait and landscape.",
    why: [
      "A near-square wallpaper looks right whichever way the tablet is held.",
      "Free downloads in the browser on iPad and Android tablets.",
    ],
    tips: ["Choose images with the subject centred.", "Avoid text near the edges.", "Use a calm image behind many app icons."],
    faq: [
      { q: "Why near-square?", a: "Tablets rotate; a square image crops well both ways." },
      { q: "Can I use phone wallpapers on a tablet?", a: "They'll be cropped in landscape." },
    ],
  }),
  W({
    slug: "lock-screen-wallpapers",
    group: "device",
    match: { shape: "phone", categories: ["minimal", "dark", "gradient", "abstract"] },
    keyword: "lock screen wallpapers",
    title: "Lock screen wallpapers — clean portrait backgrounds",
    description: "Lock screen wallpapers with room for the clock and notifications: minimal, dark, gradient and abstract portrait images, free from the Frenzsave gallery.",
    h1: "Lock screen wallpapers",
    lead: "Clean portrait images that leave room for the clock and notifications.",
    why: [
      "Minimal, dark, gradient and abstract images keep the time and notifications readable.",
      "All portrait, shaped for a phone.",
    ],
    tips: ["Keep the top third calm.", "Use high contrast with the clock colour.", "Change it weekly for a fresh look."],
    faq: [
      { q: "Should lock and home screens match?", a: "Not necessarily — many people use a bold lock screen and a calm home screen." },
      { q: "Do these work on Android and iPhone?", a: "Yes." },
    ],
  }),
  W({
    slug: "home-screen-wallpapers",
    group: "device",
    match: { shape: "phone", categories: ["minimal", "texture", "gradient"] },
    keyword: "home screen wallpapers",
    title: "Home screen wallpapers — calm backgrounds for your apps",
    description: "Home screen wallpapers that keep app icons readable: minimal, texture and gradient portrait images, free to download from the Frenzsave gallery.",
    h1: "Home screen wallpapers",
    lead: "Calm portrait backgrounds that keep your app icons easy to read.",
    why: [
      "Busy images fight with icons; minimal, texture and gradient ones don't.",
      "Portrait shape fits your phone's home screen.",
    ],
    tips: ["Pick low-detail images.", "Match icon colours to the wallpaper.", "Try a dark image for battery saving on OLED."],
    faq: [
      { q: "Why do my icons look messy?", a: "A busy wallpaper competes with them; try a minimal one." },
      { q: "Can I blur a wallpaper?", a: "Some phones offer blur for the home screen in their settings." },
    ],
  }),
  W({
    slug: "dual-monitor-wallpapers",
    group: "device",
    match: { shape: "desktop", minEdge: 3840 },
    keyword: "wallpapers for big monitors",
    title: "Wallpapers for big monitors — 4K landscape",
    description: "4K landscape wallpapers for large monitors, measured at 3840 pixels or more across. Free downloads from the Frenzsave gallery.",
    h1: "Wallpapers for big monitors",
    lead: "Landscape images at 4K or more — sharp on large monitors.",
    why: [
      "A big monitor shows every pixel; 4K keeps it sharp.",
      "Landscape shape means no stretching.",
    ],
    tips: ["Use one image per monitor.", "Choose wide, horizon-style scenes.", "Avoid faces near the edges."],
    faq: [
      { q: "Do you have ultrawide wallpapers?", a: "Not as a separate set; choose 4K landscape and crop to fit." },
      { q: "Will it fill two monitors?", a: "Set one image per monitor." },
    ],
  }),

  /* ── by style ── */
  W({
    slug: "dark-wallpapers",
    group: "style",
    match: { categories: ["dark"] },
    keyword: "dark wallpapers",
    title: "Free dark wallpapers — for phone and desktop",
    description: "Free dark wallpapers for phone and desktop from the Frenzsave library. Easy on the eyes at night and on OLED screens. Download from the gallery.",
    h1: "Free dark wallpapers",
    lead: "Dark backgrounds that are easy on the eyes at night.",
    why: [
      "Dark images keep icons and text readable in dark mode.",
      "On OLED screens, dark pixels use less power.",
    ],
    tips: ["Pair with dark mode.", "Choose a subtle highlight for depth.", "Lower brightness at night."],
    faq: [
      { q: "Do dark wallpapers save battery?", a: "On OLED and AMOLED screens, darker pixels use less power." },
      { q: "Are they for phone or desktop?", a: "Both — check each picture's shape." },
    ],
  }),
  W({
    slug: "black-wallpapers",
    group: "style",
    match: { categories: ["dark"], words: ["black"] },
    keyword: "black wallpapers",
    title: "Black wallpapers — deep, simple backgrounds",
    description: "Black wallpapers and near-black backgrounds for OLED phones and dark setups. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Black wallpapers",
    lead: "Deep, near-black backgrounds for OLED phones and dark desktops.",
    why: [
      "Black backgrounds make app icons and widgets stand out.",
      "Ideal for a clean, distraction-free screen.",
    ],
    tips: ["Use with white icons.", "Add one accent colour.", "Great for always-on displays."],
    faq: [
      { q: "Is pure black better on OLED?", a: "Darker pixels use less power on OLED screens." },
      { q: "Are these all pure black?", a: "They're dark images; some have subtle detail." },
    ],
  }),
  W({
    slug: "minimalist-wallpapers",
    group: "style",
    match: { categories: ["minimal"] },
    keyword: "minimalist wallpapers",
    title: "Minimalist wallpapers — simple, clean backgrounds",
    description: "Minimalist wallpapers with clean shapes and lots of space, for phone and desktop. Free downloads from the Frenzsave gallery.",
    h1: "Minimalist wallpapers",
    lead: "Clean shapes and lots of space for a calm screen.",
    why: [
      "Minimal images keep your screen readable and calm.",
      "They suit both lock screens and home screens.",
    ],
    tips: ["Use with a monochrome icon pack.", "Choose one colour family.", "Leave the clock area empty."],
    faq: [
      { q: "Are minimalist wallpapers good for focus?", a: "Fewer details means fewer distractions." },
      { q: "Phone or desktop?", a: "Both — check the shape." },
    ],
  }),
  W({
    slug: "simple-wallpapers",
    group: "style",
    match: { categories: ["minimal", "gradient"] },
    keyword: "simple wallpapers",
    title: "Simple wallpapers — plain, tidy backgrounds",
    description: "Simple wallpapers — minimal shapes and smooth gradients — for a tidy phone or desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Simple wallpapers",
    lead: "Minimal shapes and smooth colour for a tidy screen.",
    why: [
      "Simple backgrounds never fight with icons or widgets.",
      "They age well — you won't tire of them quickly.",
    ],
    tips: ["Pick a colour you like seeing every day.", "Use the same image on all devices.", "Combine with widgets."],
    faq: [
      { q: "What counts as simple?", a: "This page shows the minimal and gradient categories." },
      { q: "Are these simple wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "abstract-wallpapers",
    group: "style",
    match: { categories: ["abstract"] },
    keyword: "abstract wallpapers",
    title: "Abstract wallpapers — shapes, colour and flow",
    description: "Abstract wallpapers full of shape, colour and flow for phone and desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Abstract wallpapers",
    lead: "Shape, colour and flow — art for your screen.",
    why: [
      "Abstract images look good at any crop.",
      "Bold colour makes a statement on a lock screen.",
    ],
    tips: ["Use a bold abstract for the lock screen.", "Pick a calmer one for home.", "Match it to your phone case."],
    faq: [
      { q: "Do abstract wallpapers crop well?", a: "Usually — there's no subject to cut off." },
      { q: "Are these abstract wallpapers for phone or desktop?", a: "Both." },
    ],
  }),
  W({
    slug: "gradient-wallpapers",
    group: "style",
    match: { categories: ["gradient"] },
    keyword: "gradient wallpapers",
    title: "Gradient wallpapers — smooth colour backgrounds",
    description: "Gradient wallpapers with smooth colour blends for phone and desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Gradient wallpapers",
    lead: "Smooth colour blends that make any screen feel calm.",
    why: [
      "Gradients keep text and icons readable everywhere.",
      "They suit light and dark mode alike.",
    ],
    tips: ["Choose higher resolution to avoid banding.", "Match the colours to your mood.", "Pair with glassy widgets."],
    faq: [
      { q: "Why do some gradients show bands?", a: "Low-resolution or compressed files can; choose HD or better." },
      { q: "Are these gradient wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "aesthetic-wallpapers",
    group: "style",
    match: { categories: ["minimal", "gradient", "abstract"] },
    keyword: "aesthetic wallpapers",
    title: "Aesthetic wallpapers — soft, stylish backgrounds",
    description: "Aesthetic wallpapers from minimal, gradient and abstract styles, for a stylish phone or desktop. Free downloads from the Frenzsave gallery.",
    h1: "Aesthetic wallpapers",
    lead: "Soft colours and clean shapes for a stylish setup.",
    why: [
      "Minimal, gradient and abstract styles build a consistent look.",
      "Match your wallpaper, widgets and icons for a complete theme.",
    ],
    tips: ["Choose a colour palette first.", "Keep the same style on lock and home.", "Use matching widgets."],
    faq: [
      { q: "What makes a wallpaper aesthetic?", a: "Mostly a consistent palette and clean composition." },
      { q: "Where do I download?", a: "From the Frenzsave gallery, free." },
    ],
  }),
  W({
    slug: "colorful-wallpapers",
    group: "style",
    match: { categories: ["abstract", "gradient"] },
    keyword: "colorful wallpapers",
    title: "Colourful wallpapers — bright, bold backgrounds",
    description: "Colourful wallpapers — bright abstract shapes and vivid gradients — for phone and desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Colourful wallpapers",
    lead: "Bright abstracts and vivid gradients for a cheerful screen.",
    why: [
      "Colour lifts a plain phone instantly.",
      "Vivid images shine on OLED screens.",
    ],
    tips: ["Pick a bright one behind light icons with a shadow.", "Try a colourful lock screen and calm home screen.", "Pick colours that match your case."],
    faq: [
      { q: "Do bright wallpapers drain battery?", a: "On OLED, bright pixels use more power than dark ones." },
      { q: "Are these colorful wallpapers for phone or desktop?", a: "Both." },
    ],
  }),
  W({
    slug: "texture-wallpapers",
    group: "style",
    match: { categories: ["texture"] },
    keyword: "texture wallpapers",
    title: "Texture wallpapers — paper, stone, fabric and more",
    description: "Texture wallpapers with real surface detail for phone and desktop backgrounds. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Texture wallpapers",
    lead: "Real surface detail that makes a screen feel tactile.",
    why: [
      "Textures add depth without a busy subject.",
      "They sit nicely behind app icons.",
    ],
    tips: ["Use HD or better so detail stays crisp.", "Pick neutral tones for home screens.", "Try a texture with a dark theme."],
    faq: [
      { q: "Are textures good for home screens?", a: "Yes — they add depth without clutter." },
      { q: "Are these texture wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "cool-wallpapers",
    group: "style",
    match: { categories: ["abstract", "dark", "cars", "city"] },
    keyword: "cool wallpapers",
    title: "Cool wallpapers — bold picks for phone and PC",
    description: "Cool wallpapers from abstract, dark, car and city styles for phone and PC. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Cool wallpapers",
    lead: "Bold abstracts, dark scenes, cars and city lights.",
    why: [
      "A mix of the library's boldest styles in one place.",
      "Shapes for both phones and desktops.",
    ],
    tips: ["Pick one for your lock screen.", "Match it to your theme colour.", "Refresh it every few weeks."],
    faq: [
      { q: "Which categories are here?", a: "Abstract, dark, cars and city." },
      { q: "Are these cool wallpapers free?", a: "Yes." },
    ],
  }),

  /* ── by subject ── */
  W({
    slug: "nature-wallpapers-hd",
    group: "subject",
    match: { categories: ["nature"], minEdge: 1920 },
    keyword: "nature wallpapers HD",
    title: "Nature wallpapers in HD — landscapes and greenery",
    description: "HD nature wallpapers — landscapes, forests, water and skies — measured at 1920 pixels or more. Free downloads from the Frenzsave gallery.",
    h1: "Nature wallpapers in HD",
    lead: "Landscapes, forests, water and skies, all HD or better.",
    why: [
      "Nature images calm a busy screen.",
      "Every picture here is measured HD or better.",
    ],
    tips: ["Use landscapes on desktop.", "Use tall forests or waterfalls on phones.", "Pick greenery for a fresh feel."],
    faq: [
      { q: "Are they real photos?", a: "They're from the library's nature category." },
      { q: "Are these nature wallpapers in HD HD?", a: "Yes — 1920 pixels or more on the long edge." },
    ],
  }),
  W({
    slug: "landscape-wallpapers",
    group: "subject",
    match: { categories: ["nature"], shape: "desktop" },
    keyword: "landscape wallpapers",
    title: "Landscape wallpapers — wide nature scenes for desktop",
    description: "Wide landscape wallpapers from the nature collection, shaped for monitors and laptops. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Landscape wallpapers",
    lead: "Wide nature scenes, shaped for monitors and laptops.",
    why: [
      "Landscape-shaped nature images fill a desktop naturally.",
      "Horizons give icons a calm place to sit.",
    ],
    tips: ["Put icons over the sky.", "Wide scenes look best at 2K or 4K on a monitor.", "Rotate scenes with the seasons."],
    faq: [
      { q: "Are these for phones?", a: "They're landscape-shaped; see the phone nature page for portrait." },
      { q: "Are these landscape wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "nature-phone-wallpapers",
    group: "subject",
    match: { categories: ["nature"], shape: "phone" },
    keyword: "nature phone wallpapers",
    title: "Nature phone wallpapers — portrait greenery and skies",
    description: "Portrait nature wallpapers for phones: forests, waterfalls, flowers and skies. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Nature wallpapers for your phone",
    lead: "Portrait nature scenes — forests, water, flowers and skies.",
    why: [
      "Tall nature shots fill a phone screen beautifully.",
      "Calming images make every unlock a little nicer.",
    ],
    tips: ["Choose a sky area for the clock.", "Use a forest for home, a sky for lock.", "Prefer HD or better."],
    faq: [
      { q: "Will they fit my phone?", a: "Yes — they're measured portrait." },
      { q: "Can I use them on iPhone and Android?", a: "Yes." },
    ],
  }),
  W({
    slug: "city-wallpapers",
    group: "subject",
    match: { categories: ["city"] },
    keyword: "city wallpapers",
    title: "City wallpapers — skylines, streets and night lights",
    description: "City wallpapers — skylines, streets and night lights — for phone and desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "City wallpapers",
    lead: "Skylines, streets and night lights for your screen.",
    why: [
      "City scenes bring energy to a phone or desktop.",
      "Night cities pair well with dark mode.",
    ],
    tips: ["Use night scenes with dark mode.", "Skylines suit desktops.", "Street scenes suit phones."],
    faq: [
      { q: "Are there night city wallpapers?", a: "Browse the city category below." },
      { q: "Are these city wallpapers for phone or desktop?", a: "Both — check the shape." },
    ],
  }),
  W({
    slug: "skyline-wallpapers",
    group: "subject",
    match: { categories: ["city"], shape: "desktop" },
    keyword: "skyline wallpapers",
    title: "Skyline wallpapers — wide city views for desktop",
    description: "Wide skyline and city view wallpapers shaped for desktops and laptops. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Skyline wallpapers",
    lead: "Wide city views shaped for your monitor.",
    why: [
      "A skyline's wide format suits a desktop perfectly.",
      "The sky gives icons room to breathe.",
    ],
    tips: ["Keep icons in the open sky above the buildings.", "Choose a skyline at dusk for warmth.", "Use 4K on big monitors."],
    faq: [
      { q: "Are these landscape?", a: "Yes — measured landscape." },
      { q: "Are these skyline wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "car-wallpapers",
    group: "subject",
    match: { categories: ["cars"] },
    keyword: "car wallpapers",
    title: "Car wallpapers — sports cars and classics",
    description: "Car wallpapers for phone and desktop: sports cars, classics and details. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Car wallpapers",
    lead: "Sports cars, classics and close-up details.",
    why: [
      "Car shots look great on lock screens and desktops alike.",
      "Free, full resolution, from the gallery.",
    ],
    tips: ["Use side profiles on desktop.", "Use front shots on phones.", "Dark car photos pair with dark mode."],
    faq: [
      { q: "Are there phone car wallpapers?", a: "See the phone car wallpapers page." },
      { q: "Can I use them commercially?", a: "No. They're for personal use on your own devices." },
    ],
  }),
  W({
    slug: "car-phone-wallpapers",
    group: "subject",
    match: { categories: ["cars"], shape: "phone" },
    keyword: "car phone wallpapers",
    title: "Car phone wallpapers — portrait car shots",
    description: "Portrait car wallpapers for phones, from the Frenzsave car collection. Free full-resolution downloads from the gallery.",
    h1: "Car wallpapers for your phone",
    lead: "Portrait car shots that fill a phone screen.",
    why: [
      "Measured portrait, so they fit a phone without bars.",
      "A favourite car on every unlock.",
    ],
    tips: ["Keep the car below the clock.", "Choose dark shots for OLED.", "Swap them like you'd swap a car poster."],
    faq: [
      { q: "Do they fit iPhone and Android?", a: "Yes." },
      { q: "Are these car phone wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "car-desktop-wallpapers",
    group: "subject",
    match: { categories: ["cars"], shape: "desktop" },
    keyword: "car desktop wallpapers",
    title: "Car desktop wallpapers — wide car shots",
    description: "Landscape car wallpapers for desktops and laptops from the Frenzsave car collection. Free full-resolution downloads.",
    h1: "Car wallpapers for your desktop",
    lead: "Wide car shots shaped for monitors and laptops.",
    why: [
      "Landscape shots show the full car.",
      "Free and full resolution from the gallery.",
    ],
    tips: ["Choose side profiles.", "Use 4K for big monitors.", "Keep icons away from the car."],
    faq: [
      { q: "Are they landscape?", a: "Yes — measured landscape." },
      { q: "Are these car desktop wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "community-wallpapers",
    group: "subject",
    match: { categories: ["community"] },
    keyword: "community wallpapers",
    title: "Community wallpapers — shared by Frenzsave members",
    description: "Wallpapers shared by Frenzsave members in the community collection, free to browse and download from the gallery.",
    h1: "Community wallpapers",
    lead: "Wallpapers shared by Frenzsave members.",
    why: [
      "A collection that grows as members share.",
      "Each one is free to download for your own devices.",
    ],
    tips: ["Like the ones you love.", "Save favourites in the gallery.", "Follow members whose style you like."],
    faq: [
      { q: "Can I share my own wallpapers?", a: "Members can upload to the community collection in the gallery." },
      { q: "Are these community wallpapers free?", a: "Yes, for personal use." },
    ],
  }),
  W({
    slug: "night-wallpapers",
    group: "subject",
    match: { categories: ["dark", "city"], words: ["night", "moon", "star"] },
    keyword: "night wallpapers",
    title: "Night wallpapers — dark skies and city lights",
    description: "Night wallpapers — dark scenes and city lights — for phone and desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Night wallpapers",
    lead: "Dark scenes and city lights for evening screens.",
    why: [
      "Night scenes suit dark mode and low light.",
      "Easy on the eyes in bed.",
    ],
    tips: ["Turn brightness down for night-time use.", "Match it with your phone's dark mode schedule.", "Use warm lights for a cosy feel."],
    faq: [
      { q: "Which categories have night wallpapers?", a: "Dark and city, plus wallpapers named for the night." },
      { q: "Are these night wallpapers free?", a: "Yes." },
    ],
  }),

  /* ── style for your screen ── */
  W({
    slug: "dark-iphone-wallpapers",
    group: "combo",
    match: { categories: ["dark"], shape: "phone" },
    keyword: "dark iPhone wallpapers",
    title: "Dark iPhone wallpapers — portrait, OLED-friendly",
    description: "Dark portrait wallpapers for iPhone, great with dark mode and OLED screens. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Dark wallpapers for iPhone",
    lead: "Portrait dark wallpapers that suit dark mode and OLED iPhones.",
    why: [
      "Dark portrait images keep the lock screen calm at night.",
      "On OLED iPhones, dark pixels use less power.",
    ],
    tips: ["Use with dark mode.", "Pick a subtle highlight at the bottom.", "Pair with white widgets."],
    faq: [
      { q: "Do they save battery?", a: "On OLED iPhones, darker pixels use less power." },
      { q: "Will they fit?", a: "They're measured portrait." },
    ],
  }),
  W({
    slug: "dark-desktop-wallpapers",
    group: "combo",
    match: { categories: ["dark"], shape: "desktop" },
    keyword: "dark desktop wallpapers",
    title: "Dark desktop wallpapers — landscape for night work",
    description: "Dark landscape wallpapers for Windows and Mac desktops, easy on the eyes for late work. Free full-resolution downloads.",
    h1: "Dark wallpapers for your desktop",
    lead: "Landscape dark backgrounds for late-night work.",
    why: [
      "Dark desktops reduce glare behind your windows.",
      "They match dark mode in Windows and macOS.",
    ],
    tips: ["Turn on dark mode.", "Use a subtle texture for depth.", "Keep icons light."],
    faq: [
      { q: "Are these dark desktop wallpapers landscape?", a: "Yes." },
      { q: "Windows and Mac?", a: "Both." },
    ],
  }),
  W({
    slug: "minimalist-iphone-wallpapers",
    group: "combo",
    match: { categories: ["minimal"], shape: "phone" },
    keyword: "minimalist iPhone wallpapers",
    title: "Minimalist iPhone wallpapers — clean portrait designs",
    description: "Minimalist portrait wallpapers for iPhone with space for the clock and widgets. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Minimalist wallpapers for iPhone",
    lead: "Clean portrait designs with space for the clock and widgets.",
    why: [
      "Minimal portrait images keep iOS widgets readable.",
      "Calm, simple and easy to live with.",
    ],
    tips: ["Leave the top empty for the clock.", "Use tinted icons.", "Match the lock screen font colour."],
    faq: [
      { q: "Do they work with widgets?", a: "Yes — there's space for them." },
      { q: "Will these minimalist iPhone wallpapers fit my phone?", a: "They're measured portrait." },
    ],
  }),
  W({
    slug: "minimalist-desktop-wallpapers",
    group: "combo",
    match: { categories: ["minimal"], shape: "desktop" },
    keyword: "minimalist desktop wallpapers",
    title: "Minimalist desktop wallpapers — clean landscape designs",
    description: "Minimalist landscape wallpapers for a clean Windows or Mac desktop. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Minimalist wallpapers for your desktop",
    lead: "Clean landscape designs for a focused desktop.",
    why: [
      "A minimal desktop helps you focus.",
      "Icons stay readable on simple backgrounds.",
    ],
    tips: ["Hide desktop icons for a clean look.", "Use one accent colour.", "Pair with a dark or light theme."],
    faq: [
      { q: "Are these minimalist desktop wallpapers landscape?", a: "Yes." },
      { q: "Are these minimalist desktop wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "abstract-phone-wallpapers",
    group: "combo",
    match: { categories: ["abstract"], shape: "phone" },
    keyword: "abstract phone wallpapers",
    title: "Abstract phone wallpapers — bold portrait art",
    description: "Abstract portrait wallpapers for phones — bold shapes and colour. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "Abstract wallpapers for your phone",
    lead: "Bold portrait shapes and colour for your lock screen.",
    why: [
      "Abstract art crops well on any phone.",
      "A bold lock screen with a calm home screen works well.",
    ],
    tips: ["Use bold for lock, calm for home.", "Match it to your case.", "Choose HD or sharper so shapes stay crisp."],
    faq: [
      { q: "Will these abstract phone wallpapers fit my phone?", a: "They're measured portrait." },
      { q: "Are these abstract phone wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "gradient-phone-wallpapers",
    group: "combo",
    match: { categories: ["gradient"], shape: "phone" },
    keyword: "gradient phone wallpapers",
    title: "Gradient phone wallpapers — smooth portrait colour",
    description: "Portrait gradient wallpapers for phones — smooth colour blends that keep icons readable. Free downloads from the Frenzsave gallery.",
    h1: "Gradient wallpapers for your phone",
    lead: "Smooth portrait colour blends that keep icons readable.",
    why: [
      "Gradients make icons and widgets pop.",
      "They look clean in light and dark mode.",
    ],
    tips: ["Choose HD to avoid banding.", "Match the gradient to your theme.", "Use glassy widgets."],
    faq: [
      { q: "Will these gradient phone wallpapers fit my phone?", a: "They're measured portrait." },
      { q: "Are these gradient phone wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "4k-phone-wallpapers",
    group: "combo",
    match: { shape: "phone", minEdge: 3840 },
    keyword: "4K phone wallpapers",
    title: "4K phone wallpapers — portrait, measured 4K",
    description: "Portrait phone wallpapers measured at 3840 pixels or more on the long edge — real 4K. Free downloads from the Frenzsave gallery.",
    h1: "4K wallpapers for your phone",
    lead: "Portrait wallpapers measured at real 4K.",
    why: [
      "More pixels than any phone screen, so they stay crisp when zoomed.",
      "Measured, never assumed.",
    ],
    tips: ["Save 4K phone files on Wi-Fi — they're large.", "Use for lock screens with depth effects.", "Expect larger files."],
    faq: [
      { q: "Do phones need 4K?", a: "Not usually, but it keeps zoomed and parallax wallpapers crisp." },
      { q: "Are these 4K phone wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "4k-desktop-wallpapers",
    group: "combo",
    match: { shape: "desktop", minEdge: 3840 },
    keyword: "4K desktop wallpapers",
    title: "4K desktop wallpapers — landscape, measured 4K",
    description: "Landscape desktop wallpapers measured at 3840 pixels or more — real 4K for big monitors. Free downloads from the Frenzsave gallery.",
    h1: "4K wallpapers for your desktop",
    lead: "Landscape wallpapers measured at real 4K for big, sharp monitors.",
    why: [
      "4K fills a 4K monitor pixel for pixel.",
      "Sharp on Retina and high-density screens.",
    ],
    tips: ["Match your monitor's resolution.", "Use Wi-Fi for 4K desktop files.", "Use wide scenes."],
    faq: [
      { q: "Will they fit a 1080p monitor?", a: "Yes — your computer scales them down." },
      { q: "Are these 4K desktop wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "texture-phone-wallpapers",
    group: "combo",
    match: { categories: ["texture"], shape: "phone" },
    keyword: "texture phone wallpapers",
    title: "Texture phone wallpapers — tactile portrait backgrounds",
    description: "Portrait texture wallpapers for phones — tactile backgrounds that sit well behind app icons. Free downloads from the Frenzsave gallery.",
    h1: "Texture wallpapers for your phone",
    lead: "Tactile portrait backgrounds that sit well behind your apps.",
    why: [
      "Textures add depth without clutter.",
      "Neutral tones suit any icon set.",
    ],
    tips: ["Choose neutral tones for home.", "Use HD for crisp detail.", "Pair with minimal icons."],
    faq: [
      { q: "Will these texture phone wallpapers fit my phone?", a: "They're measured portrait." },
      { q: "Are these texture phone wallpapers free?", a: "Yes." },
    ],
  }),
  W({
    slug: "city-phone-wallpapers",
    group: "combo",
    match: { categories: ["city"], shape: "phone" },
    keyword: "city phone wallpapers",
    title: "City phone wallpapers — portrait streets and lights",
    description: "Portrait city wallpapers for phones — streets, towers and lights. Free full-resolution downloads from the Frenzsave gallery.",
    h1: "City wallpapers for your phone",
    lead: "Portrait streets, towers and lights.",
    why: [
      "Tall buildings suit a tall phone screen.",
      "City lights shine on OLED displays.",
    ],
    tips: ["Use night shots with dark mode.", "Keep towers below the clock.", "Pick HD or better so lights and windows stay sharp."],
    faq: [
      { q: "Will these city phone wallpapers fit my phone?", a: "They're measured portrait." },
      { q: "Are these city phone wallpapers free?", a: "Yes." },
    ],
  }),

  /* ── how to ── */
  W({
    slug: "how-to-set-wallpaper-on-iphone",
    group: "help",
    match: { shape: "phone", minEdge: 1920 },
    keyword: "how to set wallpaper on iPhone",
    title: "How to set a wallpaper on iPhone — step by step",
    description: "How to set a wallpaper on iPhone: download it, save it to Photos, and use it for the lock screen, home screen or both. With HD wallpapers to try.",
    h1: "How to set a wallpaper on iPhone",
    lead: "Download it, save it to Photos, then set it for your lock screen, home screen or both.",
    why: [
      "In Photos, open the image, tap Share, then Use as Wallpaper.",
      "Or long-press the lock screen, tap +, and choose Photos.",
    ],
    tips: ["Pinch to position before confirming.", "Turn off Perspective Zoom for an exact fit.", "Choose a different home screen if you like."],
    faq: [
      { q: "Why is my wallpaper blurry?", a: "Use an HD or better image, like the ones below." },
      { q: "Where do downloads go?", a: "Safari saves to Files or Photos depending on your choice." },
    ],
  }),
  W({
    slug: "how-to-set-wallpaper-on-android",
    group: "help",
    match: { shape: "phone", minEdge: 1920 },
    keyword: "how to set wallpaper on Android",
    title: "How to set a wallpaper on Android — step by step",
    description: "How to set a wallpaper on Android: download it, open it in Gallery or Photos, and set it for home, lock or both. With HD wallpapers to try.",
    h1: "How to set a wallpaper on Android",
    lead: "Download it, open it in Gallery or Photos, and set it for home, lock or both.",
    why: [
      "Open the downloaded image and choose Set as wallpaper.",
      "Or long-press the home screen and choose Wallpapers.",
    ],
    tips: ["Crop to keep the subject centred.", "Set different images for home and lock.", "Use HD or better."],
    faq: [
      { q: "Where do downloads go on Android?", a: "Usually the Downloads folder or Gallery." },
      { q: "Why does it look stretched?", a: "Use a portrait image, like the ones below." },
    ],
  }),
  W({
    slug: "how-to-set-wallpaper-on-windows",
    group: "help",
    match: { shape: "desktop", minEdge: 1920 },
    keyword: "how to set wallpaper on Windows",
    title: "How to set a desktop wallpaper on Windows",
    description: "How to set a desktop wallpaper on Windows 10 and 11: download it, right-click, Set as desktop background. With HD landscape wallpapers to try.",
    h1: "How to set a wallpaper on Windows",
    lead: "Download it, right-click it, and choose Set as desktop background.",
    why: [
      "Or open Settings, Personalisation, Background, and browse to the file.",
      "Choose Fill so the image covers the screen.",
    ],
    tips: ["Pick an image at your screen's resolution.", "Use a slideshow for variety.", "Match accent colour to the image."],
    faq: [
      { q: "How do I set different wallpapers per monitor?", a: "In Settings, Background, right-click an image to choose the monitor." },
      { q: "Why is it blurry?", a: "Use HD or better for your screen size." },
    ],
  }),
  W({
    slug: "how-to-set-wallpaper-on-mac",
    group: "help",
    match: { shape: "desktop", minEdge: 2560 },
    keyword: "how to set wallpaper on Mac",
    title: "How to set a desktop wallpaper on a Mac",
    description: "How to set a desktop wallpaper on a Mac: download it, open System Settings, Wallpaper, and add the image. With 2K+ landscape wallpapers for Retina.",
    h1: "How to set a wallpaper on a Mac",
    lead: "Download it, open System Settings, Wallpaper, and add your image.",
    why: [
      "Or right-click the image in Finder and choose Set Desktop Picture.",
      "Retina screens look best with 2K or 4K images.",
    ],
    tips: ["Use Fill Screen.", "Choose 2K or 4K for Retina.", "Set different images per display."],
    faq: [
      { q: "Why does it look soft on Retina?", a: "Use 2K or 4K, like the wallpapers below." },
      { q: "Can I use a folder of wallpapers?", a: "Add a folder in Wallpaper settings and rotate them." },
    ],
  }),
  W({
    slug: "free-wallpaper-download",
    group: "help",
    match: {},
    keyword: "free wallpaper download",
    title: "Free wallpaper download — how it works on Frenzsave",
    description: "How free wallpaper downloads work on Frenzsave: no account needed, a short rewarded ad and a daily cap on the free tier, and no ads on paid plans.",
    h1: "Free wallpaper downloads, explained",
    lead: "No account needed. Free downloads are funded by a short ad; paid plans skip it.",
    why: [
      "Browse and download signed out; an account is only needed to like, save or comment.",
      "Free downloads have a daily cap and a short rewarded ad that plays while the file downloads.",
    ],
    tips: ["Download what you'll use today.", "Closing the ad card doesn't cancel the download.", "Paid plans have no cap and no ad."],
    faq: [
      { q: "Are they really free?", a: "Yes. The free tier is funded by a short ad." },
      { q: "Can I use a free download commercially?", a: "No. Personal use on your own devices." },
    ],
  }),
  W({
    slug: "wallpaper-resolution-guide",
    group: "help",
    match: { minEdge: 2560 },
    keyword: "wallpaper resolution",
    title: "Wallpaper resolution guide — HD, 2K or 4K?",
    description: "Which wallpaper resolution do you need? HD is 1920 pixels or more, 2K is 2560 or more, 4K is 3840 or more on the long edge — measured on every wallpaper.",
    h1: "Which wallpaper resolution do you need?",
    lead: "HD, 2K or 4K — what each means and which suits your screen.",
    why: [
      "The gallery's badges are measured: HD ≥ 1920, 2K ≥ 2560, 4K ≥ 3840 pixels on the long edge.",
      "Match the long edge to your screen's for the sharpest result.",
    ],
    tips: ["Phones: HD or 2K.", "1440p monitors: 2K.", "4K monitors and TVs: 4K."],
    faq: [
      { q: "Does higher always look better?", a: "Only up to your screen's resolution; beyond that it's just a bigger file." },
      { q: "What if there's no badge?", a: "Its size wasn't recorded — judge by eye." },
    ],
  }),
  W({
    slug: "phone-vs-desktop-wallpapers",
    group: "help",
    match: { shape: "square" },
    keyword: "phone vs desktop wallpapers",
    title: "Phone vs desktop wallpapers — choosing the right shape",
    description: "Why a phone wallpaper looks wrong on a desktop: portrait vs landscape vs square, and how the gallery's Types filter helps you choose.",
    h1: "Phone or desktop: choosing the shape",
    lead: "Portrait for phones, landscape for desktops, square for tablets — the shape matters more than the picture.",
    why: [
      "The gallery's Types filter sorts by measured shape: Phone, Desktop or Square.",
      "Using the right shape avoids stretching, bars and awkward crops.",
    ],
    tips: ["Filter by Phone for handsets.", "Filter by Desktop for monitors.", "Square suits tablets and profile pictures."],
    faq: [
      { q: "Can I crop a desktop wallpaper for my phone?", a: "You can, but you lose most of the picture." },
      { q: "Where's the Types filter?", a: "In the gallery on frenzsave.com." },
    ],
  }),
  W({
    slug: "wallpaper-personal-use",
    group: "help",
    match: { minEdge: 1920 },
    keyword: "wallpaper licence",
    title: "Wallpaper licence — what personal use means",
    description: "Frenzsave wallpapers are for personal use on your own devices — not for products, client work or anything for sale. What that means in practice.",
    h1: "What personal use means",
    lead: "Use them on your own phone, tablet and computer — not in products, client work or anything you sell.",
    why: [
      "The wallpapers aren't published under a stock-photo licence.",
      "Personal use keeps the library free for everyone.",
    ],
    tips: ["Use them on your own devices.", "Don't print and sell them.", "Ask the creator for anything else."],
    faq: [
      { q: "Can I use one in a YouTube video?", a: "That isn't personal device use; don't, unless you have permission." },
      { q: "Can I share one with a friend?", a: "Share the link so they download it themselves." },
    ],
  }),
];
