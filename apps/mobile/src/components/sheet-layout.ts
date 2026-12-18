/**
 * How a bottom sheet sizes itself, with and without the keyboard (owner 2026-12-18, a screenshot: typing in the
 * Reels comment sheet pushed the sheet up under the status bar and left a strip of the video between the comment
 * box and the keyboard). Pure, so it can be tested.
 *
 * Keyboard closed: as before — a tall sheet is 70–88% of the screen, padded above the home indicator.
 * Keyboard open: the sheet sits right on the keyboard (iOS: a spacer the keyboard's height inside the sheet, so the
 * sheet's own colour runs behind it; Android: the window itself shrinks), no home-indicator padding, and never
 * taller than the room left under the status bar.
 */
export const SHEET_TOP_GAP = 12;

export type SheetLayout = {
  paddingBottom: number;
  /** Inside the sheet, under its content: the keyboard's height on iOS, else 0. */
  spacer: number;
  height?: number | string;
  minHeight?: number | string;
  maxHeight: number | string;
};

export function sheetLayout(s: { tall: boolean; keyboard: number; windowHeight: number; topInset: number; bottomInset: number; ios: boolean; gap: number }): SheetLayout {
  if (s.keyboard <= 0) {
    return { paddingBottom: Math.max(s.bottomInset, s.gap), spacer: 0, maxHeight: s.tall ? "88%" : "75%", minHeight: s.tall ? "70%" : undefined };
  }
  const spacer = s.ios ? s.keyboard : 0;
  // the room between the status bar and the keyboard (on Android the window has already shrunk to it)
  const room = s.ios ? s.windowHeight - s.keyboard - s.topInset - SHEET_TOP_GAP : null;
  if (room === null) return { paddingBottom: s.gap, spacer, maxHeight: "88%", height: s.tall ? "85%" : undefined };
  const cap = Math.max(160, Math.round(room));
  // a tall sheet keeps a fixed height (its list fills it); its height counts the keyboard spacer inside it
  return { paddingBottom: s.gap, spacer, maxHeight: cap + spacer, height: s.tall ? Math.min(Math.round(s.windowHeight * 0.88), cap) + spacer : undefined };
}
