// Environment detection: native Tauri window vs the browser/landing-demo build.
// (The window itself is native-decorated — the OS owns close/minimize/zoom — so
// there are no custom window controls to drive anymore.)

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** True inside an iframe (the landing demo) that the visitor hasn't clicked
 *  yet. Mount-time focus checks this so the embedded app never takes keys
 *  meant for the page around it. */
export function inUntouchedFrame(): boolean {
  return window.self !== window.top && !document.hasFocus();
}
