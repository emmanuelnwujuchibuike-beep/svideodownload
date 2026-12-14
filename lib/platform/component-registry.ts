/**
 * Component Registry — the Enterprise Design System's catalogue of every shared,
 * reusable UI building block.
 *
 * The brief's "Component Registry™": one place documenting each component, the
 * file it lives in, its category, its accessibility requirement and its motion
 * behaviour. It is a CATALOGUE over the real components in `components/*` and
 * `features/ui/*` — not a new abstraction — kept honest by
 * `component-registry.test.ts`: a `live` entry must point at a file that exists,
 * a `planned` one must not pretend to, and every id is unique.
 *
 * ── Three honest statuses ─────────────────────────────────────────────────────
 * Not every archetype the brief lists (Button, Input, Card) is a wrapper
 * component here: this app composes those from Tailwind utilities on the design
 * tokens rather than shipping a `<Button>`. Calling those `convention` (a
 * documented utility pattern, no component file) instead of `live` keeps the
 * catalogue truthful — it never claims a component that isn't there, and it never
 * hides a pattern that every screen actually uses.
 *
 *   live       — a real shared component file (source exists).
 *   convention — a utility-class pattern on the tokens; no wrapper component.
 *   planned    — named by the brief, not built. Honest placeholder.
 */

export type ComponentCategory =
  | "brand"
  | "icon"
  | "input"
  | "surface"
  | "overlay"
  | "navigation"
  | "feedback"
  | "media"
  | "motion"
  | "skeleton";

export type ComponentStatus = "live" | "convention" | "planned";

export interface ComponentDef {
  id: string;
  name: string;
  category: ComponentCategory;
  /** Repo-relative source. Required for `live`; optional for `convention`; empty for `planned`. */
  source: string;
  status: ComponentStatus;
  /** What the component must do to be accessible (the a11y contract). */
  a11y: string;
  /** Its motion behaviour, and how it honours reduced-motion. */
  motion: string;
  note?: string;
}

export const COMPONENTS: ComponentDef[] = [
  /* ── Brand ── */
  { id: "frenz-wordmark", name: "Frenz logo / wordmark", category: "brand", source: "components/brand/frenz-logo.tsx", status: "live", a11y: "Decorative in-chrome; the surrounding link carries the label. Standalone marks take an aria-label.", motion: "Static; no idle animation (battery rule)." },
  { id: "wow-icon", name: "Wow reaction mark", category: "brand", source: "components/brand/wow-icon.tsx", status: "live", a11y: "aria-hidden; the pressable control owns the label.", motion: "Burst on interaction only." },
  { id: "diamond-crown-badge", name: "Premium badge", category: "brand", source: "components/badges/diamond-crown-badge.tsx", status: "live", a11y: "aria-label describes the tier; not colour-only.", motion: "Static; optional shimmer under motion-safe." },

  /* ── Icon system ── */
  { id: "icon-tile", name: "Topbar icon glyph", category: "icon", source: "components/icons/icon-tile.tsx", status: "live", a11y: "Bare glyph; the wrapping button provides the accessible name.", motion: "Colour transition only." },
  { id: "module-icon-badge", name: "Module icon badge", category: "icon", source: "components/icons/module-icon-badge.tsx", status: "live", a11y: "Decorative; paired with a visible label.", motion: "Static glass tile; no idle motion." },
  { id: "nav-icon-badge", name: "Nav icon badge", category: "icon", source: "components/icons/nav-icon-badge.tsx", status: "live", a11y: "Decorative; the nav item labels it.", motion: "Active-state transition only." },
  { id: "frenz-icons", name: "Brand icon set", category: "icon", source: "components/icons/frenz-icons.tsx", status: "live", a11y: "aria-hidden glyphs; consumers label the control.", motion: "None." },

  /* ── Inputs ── */
  { id: "switch", name: "Switch / toggle", category: "input", source: "components/ui/switch.tsx", status: "live", a11y: "role=switch with aria-checked; keyboard-operable; visible focus ring.", motion: "Thumb slides on the shared duration; instant under reduced-motion." },
  { id: "theme-toggle", name: "Theme toggle", category: "input", source: "components/theme-toggle.tsx", status: "live", a11y: "Labelled button; announces the target theme; keyboard-operable.", motion: "Icon crossfade only." },
  { id: "button", name: "Button", category: "input", source: "", status: "convention", a11y: "Real <button>/<a>; visible focus-visible ring; ≥44px touch target; never colour-only state.", motion: "active:scale press; hover sheen under motion-safe.", note: "Utility-class composition on the tokens (bg-primary / rounded-2xl / shadow), not a wrapper component." },
  { id: "input", name: "Text input", category: "input", source: "", status: "convention", a11y: "Labelled (aria-label or <label>); focus ring; error text tied via aria-describedby.", motion: "Ring transition only.", note: "Utility-class pattern (h-16 rounded-2xl ring-1 focus:ring-2) on the tokens." },

  /* ── Surfaces ── */
  { id: "card", name: "Card", category: "surface", source: "", status: "convention", a11y: "Semantic sectioning; heading hierarchy preserved.", motion: "Optional compositor-only hover lift.", note: "rounded-3xl border bg-card shadow-soft/-card pattern on the tokens." },
  { id: "usage-dashboard", name: "Usage dashboard", category: "surface", source: "features/downloads/usage-dashboard.tsx", status: "live", a11y: "Labelled section; meter values in text, never bar-only.", motion: "Width transitions on the meter; none under reduced-motion." },
  { id: "frenz-avatar", name: "Frenz avatar (gradient ring, online dot)", category: "surface", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "Decorative photo; the online dot is role=img \"Online\"; the control around it carries the name.", motion: "None.", note: "Wraps StableAvatar; initial on the brand gradient when there is no photo." },
  { id: "frenz-verified-badge", name: "Frenz verified seal", category: "brand", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "role=img with aria-label + <title> \"Verified\".", motion: "Static.", note: "The design seal on the rebuilt screens; VerifiedTick stays elsewhere." },
  { id: "frenz-icon-button", name: "Frenz icon button / link (44 px)", category: "input", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "Required label → aria-label (with the count when badged); 44 px target; focus ring.", motion: "Press scale; none under reduced-motion." },
  { id: "frenz-card", name: "Frenz card (white, hairline, soft shadow)", category: "surface", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "Renders the semantic element passed in `as`.", motion: "None.", note: "Never a gradient (owner, 2026-10-18)." },
  { id: "frenz-input", name: "Frenz input / search field", category: "input", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "A real <label> (visually hidden) bound by id; 16 px text so iOS never zooms; focus ring.", motion: "None." },
  { id: "frenz-segmented-control", name: "Frenz segmented control", category: "input", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "role=radiogroup + radio/aria-checked, roving tabindex, arrow keys move the choice; 44 px segments.", motion: "Colour change only." },
  { id: "frenz-section-header", name: "Frenz section header", category: "surface", source: "features/frenz-ui/primitives.tsx", status: "live", a11y: "A real <h2>; the optional See all is a link.", motion: "None." },
  { id: "frenz-screen-icons", name: "Frenz screen icon set", category: "icon", source: "features/frenz-ui/icons.tsx", status: "live", a11y: "aria-hidden; the wrapping control names it.", motion: "None." },
  { id: "stable-avatar", name: "Stable avatar", category: "surface", source: "components/ui/stable-avatar.tsx", status: "live", a11y: "Decorative by default (alt=\"\"); the control around it carries the name.", motion: "None — a seen avatar paints in the frame it mounts (sync decode), never pops in." },
  { id: "history-panel", name: "Download history panel", category: "surface", source: "features/history/history-panel.tsx", status: "live", a11y: "Search input labelled; icon buttons carry aria-labels.", motion: "None beyond hover." },

  /* ── Overlays ── */
  { id: "admin-person-detail", name: "Admin person sheet (member or anonymous) + ban", category: "overlay", source: "features/admin/person-detail.tsx", status: "live", a11y: "role=dialog, aria-modal, tablist; Escape closes; body scroll-locked; portalled.", motion: "None — instant open." },
  { id: "admin-live-visitors", name: "Live activity — Visitors (anonymous included)", category: "surface", source: "features/admin/live-visitors.tsx", status: "live", a11y: "Each visitor is a button row; filter and window are buttons.", motion: "None." },
  { id: "download-guide-page", name: "SEO download guide template", category: "surface", source: "features/seo/download-guide-page.tsx", status: "live", a11y: "One h1; labelled sections; ordered steps with descriptive alt text; FAQ as details/summary; breadcrumb nav.", motion: "None." },
  { id: "member-countries", name: "Members by country (admin)", category: "surface", source: "features/admin/member-countries.tsx", status: "live", a11y: "Ordered lists; shares as text beside each bar.", motion: "None." },
  { id: "hero-fx", name: "Hero: sound wave and robot, 10 s turns (landing + Download)", category: "motion", source: "features/downloads/hero-fx.tsx", status: "live", a11y: "aria-hidden, pointer-events none; the robot's words are an aria-hidden copy of the H1; one still frame and no turns under Reduce Motion, Data Saver or a low-memory device.", motion: "Two WebGL2 scenes, no library: the sound wave (hero-wave.ts — the design's shader, one draw call) and a robot downloading a video (hero-robot.ts). 10 s turns as a slow cross-fade, and a visit opens with the one the last visit did not (hero-rotation.ts). 30 fps and capped pixel density on touch devices, loaded after window load + idle, only the scene on screen draws, nothing runs off screen or in a background tab; the paste box never moves." },
  { id: "guest-sign-in-prompt", name: "Guest sign-up prompt (2nd download)", category: "overlay", source: "features/downloads/guest-sign-in-prompt.tsx", status: "live", a11y: "role=dialog, aria-modal, aria-labelledby; Escape closes; body scroll-locked.", motion: "Spring in; portalled." },
  { id: "store-screen", name: "Digital codes under the wallet dashboard (0351/0352): catalogue, buy sheet, Your codes", category: "surface", source: "features/store/store-screen.tsx", status: "live", a11y: "Category chips are a tablist with aria-selected; product tiles are buttons; the buy sheet is the shared GlassSheetShell dialog; errors are role=alert; lucide icons are aria-hidden beside text.", motion: "Tiles scale on press; the sheet slides up; no animation on first paint, motion-reduce respected by the shared sheet." },
  { id: "store-order-progress", name: "Order steps: confirming payment, processing, securing your code, delivered", category: "feedback", source: "features/store/order-progress.tsx", status: "live", a11y: "An ordered list in an aria-live=polite region; the current step spins (motion-reduce: still).", motion: "Spinner on the current step only." },
  { id: "store-order-screen", name: "Order page and order-success screen with Copy code", category: "surface", source: "features/store/order-screen.tsx", status: "live", a11y: "Copy buttons are labelled per field (Code, PIN, Serial); the code is select-all text; status changes are announced by the steps list.", motion: "A pulse placeholder while the code opens (motion-reduce: still)." },
  { id: "payment-region-gate", name: "Payment region page (Africa: Korapay, rest of the world: crypto wallet)", category: "overlay", source: "features/payments/region-gate.tsx", status: "live", a11y: "role=dialog, aria-modal, aria-label (the item); Escape closes; body scroll-locked; portalled; the region pick is a radiogroup.", motion: "Bottom sheet on phones, centred on desktop; loaded by plain import() on first tap, never on first paint." },
  { id: "payment-region-choice", name: "Region choice (Africa / Rest of the world)", category: "input", source: "features/payments/region-choice.tsx", status: "live", a11y: "role=radiogroup with role=radio + aria-checked buttons; visible focus ring; lucide icons, no emoji.", motion: "Colour transition only." },
  { id: "quota-gate", name: "Quota gate dialog", category: "overlay", source: "features/downloads/quota-gate.tsx", status: "live", a11y: "role=dialog, aria-modal, aria-labelledby; Escape closes; body scroll-locked.", motion: "Spring in/out; respects AnimatePresence + reduced-motion." },
  { id: "command-center", name: "Command centre (⌘K)", category: "overlay", source: "features/navigation/command-center.tsx", status: "live", a11y: "Dialog semantics; arrow-key navigation; focus trapped; labelled results.", motion: "Fade/scale in; reduced-motion aware." },
  { id: "floating-progress", name: "Floating download card", category: "overlay", source: "features/downloads/floating-progress.tsx", status: "live", a11y: "role=status, aria-live=polite; dismiss button labelled.", motion: "Spring slide-in from the bottom." },
  { id: "limit-go-pro", name: "Daily-limit Go Pro button", category: "overlay", source: "features/downloads/limit-go-pro.tsx", status: "live", a11y: "A real button (checkout); the countdown is aria-live=off.", motion: "Press scale only." },
  { id: "toast", name: "Toast", category: "feedback", source: "features/ui/toast.tsx", status: "live", a11y: "role=status/alert with aria-live; auto-dismiss pauses on focus.", motion: "Slide/fade; reduced-motion shortens to a fade." },
  { id: "sheet", name: "Bottom sheet", category: "overlay", source: "", status: "convention", a11y: "role=dialog, aria-modal; drag handle labelled; Escape + scrim close; scroll-locked.", motion: "Shared spring token; drag-to-dismiss.", note: "A repeated pattern (thread options, composer) on the shared spring token, not one wrapper yet." },

  /* ── Navigation ── */
  { id: "search-trigger", name: "Search trigger", category: "navigation", source: "features/navigation/search-trigger.tsx", status: "live", a11y: "Labelled button; opens the command centre; keyboard shortcut hinted.", motion: "None." },
  { id: "downloads-entry", name: "Downloads entry", category: "navigation", source: "features/downloads/downloads-entry.tsx", status: "live", a11y: "Labelled link (aria-label/title); auth-aware target; prefetched.", motion: "Colour transition only." },
  { id: "pull-to-refresh", name: "Pull to refresh", category: "navigation", source: "features/ui/pull-to-refresh.tsx", status: "live", a11y: "Gesture augments, never replaces, a reachable refresh; announces state.", motion: "Finger-tracked; spring release." },

  /* ── Feedback ── */
  { id: "animated-count", name: "Animated count", category: "feedback", source: "features/ui/animated-count.tsx", status: "live", a11y: "Final value is the accessible text; motion is decorative.", motion: "Tween to value; jumps instantly under reduced-motion." },
  { id: "reaction-float", name: "Reaction float", category: "feedback", source: "features/ui/reaction-float.tsx", status: "live", a11y: "Purely decorative; aria-hidden.", motion: "Float-and-fade burst on interaction only." },

  /* ── Media ── */
  { id: "download-player", name: "In-browser media player", category: "media", source: "features/downloads/download-player.tsx", status: "live", a11y: "Native controls; labelled; keyboard-operable.", motion: "Open/close transition." },
  { id: "fade-image", name: "Fade-in image", category: "media", source: "features/ui/fade-image.tsx", status: "live", a11y: "Requires meaningful alt (empty alt for decorative).", motion: "Opacity fade on load; instant under reduced-motion." },

  /* ── Motion ── */
  { id: "reveal", name: "Scroll reveal", category: "motion", source: "components/ui/reveal.tsx", status: "live", a11y: "Content must remain reachable if the observer never fires.", motion: "Fade-up when scrolled into view; disabled under reduced-motion." },
  { id: "press-icon", name: "Press icon", category: "motion", source: "components/motion/press-icon.tsx", status: "live", a11y: "Wraps a real control; label comes from it.", motion: "Scale on press; motion-safe gated." },
  { id: "lazy-mount", name: "Lazy mount", category: "motion", source: "features/ui/lazy-mount.tsx", status: "live", a11y: "Deferred content still keyboard-reachable once mounted.", motion: "Mounts on idle/visibility; no visual motion of its own." },

  /* ── Skeletons ── */
  { id: "skeleton", name: "Skeleton", category: "skeleton", source: "features/ui/skeleton.tsx", status: "live", a11y: "aria-hidden while loading; the region is aria-busy.", motion: "Shimmer under motion-safe; static otherwise." },
  { id: "page-skeletons", name: "Page skeletons", category: "skeleton", source: "features/ui/page-skeletons.tsx", status: "live", a11y: "Loading placeholders are aria-hidden; real content replaces them.", motion: "Shimmer under motion-safe." },

  /* ── Frenz AI (2026-09-07) ── */
  { id: "frenz-ai-crumb", name: "Frenz AI crumb", category: "navigation", source: "features/ai/frenz-ai-chrome.tsx", status: "live", a11y: "A nav landmark labelled Breadcrumb; the current tool carries aria-current=page and the plan seal renders only for a member who has one.", motion: "None." },
  { id: "frenz-ai-plan-badge", name: "Plan seal", category: "brand", source: "features/ai/frenz-ai-plan-badge.tsx", status: "live", a11y: "Announces the plan rather than the three letters; never the only signal that something is paid.", motion: "Static — no shimmer, no glow." },
  { id: "frenz-ai-explore", name: "Explore AI Studio", category: "surface", source: "features/ai/frenz-ai-explore.tsx", status: "live", a11y: "The grid is a list of doors, each one link (or, for a step chosen later, a button that shows where — announced through role=status); a switched-off tool is a non-focusable card with its sentence.", motion: "Hover lift under motion-safe only; the scroll to the scopes is instant under reduced motion." },
  { id: "frenz-ai-studio-card", name: "Frenz AI welcome page", category: "surface", source: "features/ai/frenz-ai-welcome.tsx", status: "live", a11y: "Server-rendered hero (h1) and trust row; the showcase is a labelled carousel; the docked actions are two links with their accessible names in text; an unavailable studio renders a static sentence instead of the actions.", motion: "No idle animation of its own (the 2026-10-05 redesign retired the ambient CTA gradient here); the showcase advances every 3 s only while on screen, visible and untouched." },
  { id: "ai-prompt-ideas", name: "Prompt ideas (What do you want to create?)", category: "input", source: "features/ai/prompts/prompt-ideas.tsx", status: "live", a11y: "A labelled section; Explore Prompts announces it opens a dialog; the requirement notice is role=status with a real button or link to fix it, and a dismiss button with a name.", motion: "None at idle; the library chunk loads on the first tap (warmed on hover or focus)." },
  { id: "ai-prompt-library", name: "Prompt library (sheet / modal)", category: "surface", source: "features/ai/prompts/prompt-library.tsx", status: "live", a11y: "A labelled modal dialog: focus enters (the search box with a precise pointer), Tab stays inside, Escape closes (or closes the confirmation first) and focus returns to the button; category chips are tabs; each Use Prompt and favourite button names its prompt; the replace/add/cancel choice is an alertdialog.", motion: "A 200 ms slide-and-fade in, off under reduced motion; cards render a page at a time as the list scrolls." },
  { id: "ai-button", name: "AI button (primary / secondary)", category: "input", source: "features/ai/design/ai-button.tsx", status: "live", a11y: "A real <button> or <a>; 48 px minimum height (54 px large); visible focus outline from the ring token; disabled state is aria-disabled or disabled, never colour alone.", motion: "Hover: 1 px lift and a 2 px icon nudge under hover-capable pointers and motion-safe only; press: scale(0.98), 140 ms. Static gradient — nothing runs at idle." },
  { id: "hero-video-show", name: "Hero video slideshow", category: "media", source: "features/hero-video/hero-video-show.tsx", status: "live", a11y: "The videos are decorative (aria-hidden, in the hero's background layer). One control pill (hero-video-controls.tsx): the speaker is a button with aria-pressed and an on/off label, Hide Text / Show Text a button with aria-pressed; hidden words are visibility:hidden (out of the accessibility tree); a refused unmute is announced in a polite live region.", motion: "Two videos alternate on the real ended event with a 700 ms opacity cross-fade; paused off screen and in a background tab; Reduce Motion, Data Saver and low-memory devices get the still poster and no video download." },
  { id: "ai-showcase", name: "AI showcase carousel", category: "media", source: "features/ai/design/ai-showcase.tsx", status: "live", a11y: "aria-roledescription carousel/slide, slides labelled 'n of N'; dots are buttons with aria-current; a pause button (WCAG 2.2.2); live region is off while autoplaying and polite when paused.", motion: "Native scroll-snap; 3 s advance via one timeout, paused by touch/wheel/key/focus/hover (6 s resume), a hidden tab or the carousel being off screen; no autoplay and no smooth scroll under reduced motion." },
  { id: "ai-members-gate", name: "AI members gate (sign-in dialog)", category: "overlay", source: "features/ai/design/ai-members-gate.tsx", status: "live", a11y: "Native <dialog> via showModal(): focus trapped, Escape closes, page behind is inert; labelled and described by its heading and body.", motion: "None — appears instantly." },
  { id: "ai-replace-characters", name: "Replace characters (who should change)", category: "surface", source: "features/ai/video/replace-characters-screen.tsx", status: "live", a11y: "A labelled modal dialog (role=dialog, aria-modal) that takes focus on opening; Escape and Back close it; every person box and row action is a button named with the person's number; the permission box is a real checkbox; refusals are role=alert, the people search and uploads role=status.", motion: "None at idle; the reference clip plays only on the member's tap; spinners stop under reduced motion.", note: "design/ReplaceCharacters.dc.html. Opened from Text to Video's Edit this video; its own lazy chunk." },
  { id: "character-replace-media-picker", name: "Photo / video picker", category: "input", source: "features/ai/character-replace/media-picker.tsx", status: "live", a11y: "A real file input labelled by the panel; keyboard-operable through the input itself, with the focus ring painted on the panel via peer-focus-visible; validation is announced in a live region.", motion: "Colour + icon-scale on drag-over; 200ms, no transform under reduced-motion." },
  { id: "character-replace-stepper", name: "Workspace stepper", category: "navigation", source: "features/ai/character-replace/stepper.tsx", status: "live", a11y: "An ordered list with aria-current=step on the active step; completed steps are buttons that go back, future steps are static.", motion: "Width transition on the progress line; none under reduced-motion." },
  { id: "character-replace-pricing", name: "Estimated cost", category: "surface", source: "features/ai/character-replace/pricing-summary.tsx", status: "live", a11y: "A description list; the pending total is announced as text, never as a spinner alone.", motion: "None." },

  /* ── Named by the brief, honestly not built ── */
  { id: "data-table", name: "Data table", category: "surface", source: "", status: "planned", a11y: "Would need column headers, sort announcements, keyboard grid nav.", motion: "—", note: "No enterprise data-grid in this product yet; lists + cards cover current needs." },
  { id: "date-picker", name: "Date / time picker", category: "input", source: "", status: "planned", a11y: "Would need a labelled calendar grid with roving focus.", motion: "—", note: "Not a surface this product exposes yet." },
  { id: "tabs", name: "Tabs primitive", category: "navigation", source: "", status: "planned", a11y: "Would need role=tablist/tab/tabpanel with arrow-key selection.", motion: "Indicator slide.", note: "Tab UIs exist inline (downloads/history); a shared ARIA-complete primitive is deferred." },
];

export function getComponentRegistry(): ComponentDef[] {
  return COMPONENTS;
}

export const COMPONENT_CATEGORIES: { id: ComponentCategory; label: string }[] = [
  { id: "brand", label: "Brand" },
  { id: "icon", label: "Icons" },
  { id: "input", label: "Inputs" },
  { id: "surface", label: "Surfaces" },
  { id: "overlay", label: "Overlays" },
  { id: "navigation", label: "Navigation" },
  { id: "feedback", label: "Feedback" },
  { id: "media", label: "Media" },
  { id: "motion", label: "Motion" },
  { id: "skeleton", label: "Skeletons" },
];

export function componentsInCategory(category: ComponentCategory): ComponentDef[] {
  return COMPONENTS.filter((c) => c.category === category);
}
