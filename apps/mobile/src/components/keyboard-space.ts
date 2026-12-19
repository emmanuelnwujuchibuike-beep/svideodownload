/**
 * The space under a screen's bottom composer (a comment box, a chat's message box). No imports, so it is tested alone.
 *
 * Owner 2026-12-19 (a screenshot of a comment being typed): "There's an empty space here while typing comment". Two
 * things stacked up between the box and the keyboard:
 *  - the KeyboardAvoidingView's offset counted a header that wasn't there: on iPhone the bar is see-through (the
 *    screen starts at the very top), so its height was added on top of the keyboard;
 *  - the box kept the home-indicator inset under it, which the keyboard already covers.
 */

/** keyboardVerticalOffset: how far below the top of the window the KeyboardAvoidingView starts. */
export function avoidOffset(o: { headerHeight: number; headerSeeThrough: boolean; above?: number }): number {
  return (o.headerSeeThrough ? 0 : o.headerHeight) + (o.above ?? 0);
}

/** Padding under the composer: the home-indicator inset while the keyboard is down, only `gap` while it is up. */
export function composerBottom(insetBottom: number, keyboardUp: boolean, gap: number): number {
  return keyboardUp ? gap : Math.max(insetBottom, gap);
}
