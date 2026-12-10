// The OS name for where a deleted note goes: "Recycle Bin" on Windows, "Trash"
// on macOS and Linux. Command titles, both context menus, the delete confirm
// and the toasts all read TRASH, so they can't disagree. Pure: no imports.

/** "Recycle Bin" for a Windows platform string, else "Trash". Case-sensitive
 *  on purpose: macOS user agents can carry "Darwin", which holds "win". */
export function trashNameFor(platform: string): "Recycle Bin" | "Trash" {
  return /Win/.test(platform) ? "Recycle Bin" : "Trash";
}

export const TRASH = trashNameFor(
  typeof navigator === "undefined" ? "" : navigator.platform || navigator.userAgent || "",
);
