// focus-trap.ts — keep Tab inside a modal panel (Settings, the shortcuts editor).
// Without it Tab walks out to the app behind the scrim, and the panel's own
// Esc handler (bound on the panel) stops hearing keys.
//
// Focus cycles through the panel's tabbable elements by hand instead of letting
// the browser move it, so the order is the same in Chromium and WebKit (Safari's
// "Tab skips buttons" setting would otherwise change it).

const CANDIDATES = "a[href], button, input, select, textarea, [tabindex]";

/** Handle a Tab keydown inside `container`: move focus to the next (Shift+Tab:
 *  previous) tabbable element, wrapping at the ends. Returns true when it
 *  handled the key. A Tab some inner handler already claimed (preventDefault,
 *  e.g. while recording a chord) is left alone. */
export function trapTab(
  e: { key: string; shiftKey: boolean; defaultPrevented: boolean; preventDefault(): void },
  container: HTMLElement | null,
): boolean {
  if (e.key !== "Tab" || e.defaultPrevented || !container) return false;
  e.preventDefault();
  const items = [
    ...(container.tabIndex >= 0 ? [container] : []),
    ...container.querySelectorAll<HTMLElement>(CANDIDATES),
  ].filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute("disabled") && el.getClientRects().length > 0,
  );
  if (!items.length) return true;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = e.shiftKey
    ? at <= 0
      ? items.length - 1
      : at - 1
    : at === -1 || at === items.length - 1
      ? 0
      : at + 1;
  items[next].focus();
  return true;
}
