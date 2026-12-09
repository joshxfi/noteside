// Pure sidebar-grouping helpers — no React, no backend (node-testable).
//
// Folders render as FLAT COLLAPSIBLE GROUPS, folders FIRST (the Obsidian /
// file-explorer convention — a folder is a place you navigate to, so it sits
// where the eye starts): one section per directory in lexicographic order,
// then a hairline divider, then the loose root notes (no header). A nested
// dir like "work/projects" is ONE group labeled with its full relative path,
// not a tree. Empty folders are first-class: an expanded empty group is just
// its header with the chevron down (the header is the drop target). The row
// model is exhaustive on purpose — both
// sidebar list variants render rows as direct children in row order, which is
// what keeps scrollRowIntoView's child-index mapping and the virtualizer's
// count exact (the divider is a row for the same reason).
import type { FolderContents, NoteMeta } from "./backend/types";

export type SidebarRow =
  | { kind: "note"; note: NoteMeta; dir: string }
  | { kind: "folder"; dir: string; count: number; collapsed: boolean }
  | { kind: "divider" }; // the hairline between the last group and the root notes

/** The directory a note path lives in ("" for a root note). */
export function noteDir(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** Union of the backend's folder list and the dirs derived from note paths
 *  (self-healing if a targeted watcher upsert outran the folder list), sorted.
 *  Ancestor chains are always completed — a nested note path or a locally
 *  patched folder entry like "a/b" also yields "a". */
export function allDirs(notes: NoteMeta[], folders: string[]): string[] {
  const dirs = new Set<string>();
  const addChain = (dir: string) => {
    while (dir && !dirs.has(dir)) {
      dirs.add(dir);
      dir = noteDir(dir);
    }
  };
  for (const f of folders) addChain(f);
  for (const n of notes) addChain(noteDir(n.path));
  return [...dirs].sort();
}

/** Flatten notes + folders into the sidebar's row model: every folder group
 *  first, then (when both exist) a divider, then the root notes. `notes` must
 *  already be in display order (pinned desc, updated desc — the backend
 *  sort); the grouping is a stable partition of it, so pinned-first-then-
 *  updated holds within each group for free. A collapsed group keeps its
 *  header row and hides its members. */
export function buildSidebarRows(
  notes: NoteMeta[],
  folders: string[],
  collapsed: ReadonlySet<string>,
): SidebarRow[] {
  const byDir = new Map<string, NoteMeta[]>();
  for (const n of notes) {
    const dir = noteDir(n.path);
    const list = byDir.get(dir);
    if (list) list.push(n);
    else byDir.set(dir, [n]);
  }
  const rows: SidebarRow[] = [];
  const dirs = allDirs(notes, folders);
  for (const dir of dirs) {
    const members = byDir.get(dir) ?? [];
    const isCollapsed = collapsed.has(dir);
    rows.push({ kind: "folder", dir, count: members.length, collapsed: isCollapsed });
    if (isCollapsed) continue;
    for (const n of members) rows.push({ kind: "note", note: n, dir });
  }
  const root = byDir.get("") ?? [];
  if (dirs.length > 0 && root.length > 0) rows.push({ kind: "divider" });
  for (const n of root) rows.push({ kind: "note", note: n, dir: "" });
  return rows;
}

/** The ids Mod-j/k step through: visible notes in visual order (headers and
 *  the members of collapsed groups are skipped). */
export function visibleNoteIds(rows: SidebarRow[]): string[] {
  const ids: string[] = [];
  for (const r of rows) if (r.kind === "note") ids.push(r.note.id);
  return ids;
}

/** The note Mod-j/k (`delta` ±1) lands on from `activeId`: the adjacent VISIBLE
 *  note in visual order, clamped at the ends. When the active note is hidden
 *  inside a collapsed group (its header was collapsed under it), stepping
 *  resumes from that group's position — down lands on the first visible note
 *  after the header, up on the last one before it — instead of teleporting to
 *  the top of the list. Null when there is nothing to move to. */
export function stepVisibleNote(
  rows: SidebarRow[],
  activeId: string | null,
  delta: number,
): string | null {
  const ids: string[] = [];
  let at = -1; // the active note's index in `ids`
  let hiddenAfter = -1; // visible notes preceding the collapsed header hiding it
  const activeDir = activeId ? noteDir(activeId) : null;
  for (const r of rows) {
    if (r.kind === "note") {
      if (r.note.id === activeId) at = ids.length;
      ids.push(r.note.id);
    } else if (r.kind === "folder" && r.collapsed && r.dir === activeDir) {
      hiddenAfter = ids.length;
    }
  }
  if (ids.length === 0) return null;
  let target: number;
  if (at >= 0) target = at + delta;
  else if (hiddenAfter >= 0) target = delta > 0 ? hiddenAfter : hiddenAfter - 1;
  else target = 0; // no note open (config buffer, empty state): start at the top
  const next = ids[Math.max(0, Math.min(ids.length - 1, target))];
  return next === activeId ? null : next;
}

/** The note to open after deleting the open note (or the folder around it):
 *  the nearest VISIBLE note after `activeId` that survives, else the nearest
 *  one before it, so the selection stays where the user was looking instead of
 *  jumping to the top of the list. `gone` says which notes the delete takes;
 *  they need not be contiguous (`work`, `work-old`, `work/projects` sort in
 *  that order). An active note hidden in a collapsed group counts from that
 *  group's header, like stepVisibleNote. Null when no visible note survives. */
export function adjacentSurvivor(
  rows: SidebarRow[],
  activeId: string | null,
  gone: (id: string) => boolean,
): string | null {
  const ids: string[] = [];
  let at = -1;
  let hiddenAt = -1;
  const activeDir = activeId ? noteDir(activeId) : null;
  for (const r of rows) {
    if (r.kind === "note") {
      if (r.note.id === activeId) at = ids.length;
      ids.push(r.note.id);
    } else if (r.kind === "folder" && r.collapsed && r.dir === activeDir) {
      hiddenAt = ids.length;
    }
  }
  // Scan forward from just past the active note (or from the hiding header),
  // then backward from just before it.
  const after = at >= 0 ? at + 1 : hiddenAt >= 0 ? hiddenAt : 0;
  const before = at >= 0 ? at - 1 : after - 1;
  for (let i = after; i < ids.length; i++) if (!gone(ids[i])) return ids[i];
  for (let i = before; i >= 0; i--) if (!gone(ids[i])) return ids[i];
  return null;
}

/** Rewrite `path` for a folder rename: "work/a.md" with work→archive becomes
 *  "archive/a.md". Paths outside the renamed dir come back unchanged. */
export function rewritePrefix(path: string, oldDir: string, newDir: string): string {
  if (path === oldDir) return newDir;
  return path.startsWith(oldDir + "/") ? newDir + path.slice(oldDir.length) : path;
}

/** "3 notes, 12 other files and 2 subfolders" — the delete-folder dialog's
 *  count line; omits zero parts, "" when everything is zero. */
export function folderDeleteSummary(c: FolderContents): string {
  const parts: string[] = [];
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (c.notes) parts.push(plural(c.notes, "note", "notes"));
  if (c.otherFiles) parts.push(plural(c.otherFiles, "other file", "other files"));
  if (c.dirs) parts.push(plural(c.dirs, "subfolder", "subfolders"));
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// Sidebar list order (matches the backend: pinned desc, then updated desc) — so
// create/delete can patch the list locally instead of refetching it over IPC.
export function metaOrder(a: NoteMeta, b: NoteMeta): number {
  return Number(b.pinned) - Number(a.pinned) || b.updated - a.updated;
}
export function insertMeta(list: NoteMeta[], meta: NoteMeta): NoteMeta[] {
  // Stable re-sort of the whole list, not just an insert: the old code refetched
  // listNotes here, which also re-slotted any note whose `updated` bumped since
  // (autosaves patch metas in place without re-sorting) — keep that behavior.
  return [...list, meta].sort(metaOrder);
}

// Watcher events often rescan to an identical list — keep the old array identity
// so the memoized sidebar doesn't re-render for nothing.
export function sameMetaList(a: NoteMeta[], b: NoteMeta[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.title !== y.title ||
      x.updated !== y.updated ||
      x.pinned !== y.pinned ||
      x.tags[0] !== y.tags[0]
    ) {
      return false;
    }
  }
  return true;
}

/** "5m ago" for a sidebar row's meta line. Every step rounds, so the boundaries
 *  are the ROUNDED ones: 44s is still "just now", 45s is already "1m ago". */
export function relTime(ms: number, now: number): string {
  const diff = now - ms;
  const s = Math.round(diff / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  const w = Math.round(d / 7);
  if (w < 5) return `${w}w ago`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.round(d / 365)}y ago`;
}
