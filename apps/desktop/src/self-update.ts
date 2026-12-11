// In-app updates through Tauri's updater plugin. check-update.ts still decides
// WHETHER a newer release exists (one GitHub API call, works for every install);
// this module installs it. The updater reads latest.json from the newest
// published release, checks the bundle's signature against the pubkey in
// tauri.conf.json, swaps the app in place, and the process plugin relaunches.
// The plugin modules are imported on demand so the web build and the landing
// demo never load them.
import { isTauri } from "./use-window-controls";

let canInstall: Promise<boolean> | null = null;

/** Can this install update itself? False outside Tauri and for a Linux .deb or
 *  .rpm install, which the package manager owns (Rust `can_self_update`). */
export function canSelfUpdate(): Promise<boolean> {
  if (!isTauri()) return Promise.resolve(false);
  canInstall ??= import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke<boolean>("can_self_update"))
    .catch(() => false);
  return canInstall;
}

/** Download progress as a fraction 0–1, or null while the size is unknown. */
export type InstallProgress = number | null;

/** The About row's install state. App owns it, so closing Settings mid-download
 *  neither hides the progress nor lets a second click start another download. */
export type InstallState =
  | { kind: "idle" }
  | { kind: "working"; progress: InstallProgress }
  | { kind: "failed" };

/** Download the latest release, install it and relaunch. Resolves false when
 *  the updater finds nothing newer; otherwise the app restarts and the promise
 *  never settles. Throws on a network, signature or install failure. `flush`
 *  lands pending writes and runs twice: before install() (the Windows installer
 *  quits the app as soon as it starts) and again before the relaunch (macOS and
 *  the AppImage keep running while the bundle is swapped, and the user may type). */
export async function installUpdate(
  onProgress: (p: InstallProgress) => void,
  flush: () => Promise<void>,
): Promise<boolean> {
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return false;
  let total = 0;
  let done = 0;
  await update.download((e) => {
    if (e.event === "Started") {
      total = e.data.contentLength ?? 0;
      onProgress(total > 0 ? 0 : null);
    } else if (e.event === "Progress") {
      done += e.data.chunkLength;
      onProgress(total > 0 ? Math.min(1, done / total) : null);
    } else {
      onProgress(1);
    }
  });
  await flush();
  await update.install();
  await flush();
  await relaunchApp();
  return true;
}

async function relaunchApp(): Promise<void> {
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}
