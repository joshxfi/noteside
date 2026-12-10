// The backend contract. Two adapters implement it: `tauri` (real IPC to the
// Rust notebook) and `mock` (in-memory, for browser dev + the landing demo).
import type { Config } from "../settings";

export type GrepMode = "plain" | "regex" | "fuzzy";

export interface NoteMeta {
  id: string;
  path: string;
  title: string;
  tags: string[];
  created: string | null;
  updated: number; // unix ms
  pinned: boolean;
}

export interface NoteDoc extends NoteMeta {
  body: string; // full raw file text (frontmatter included)
}

/** A notebook (folder) the user has opened — the switcher's recents are these. */
export interface NotebookRef {
  path: string;
  name: string; // display name (the folder's basename)
  lastOpened: number; // unix ms; 0 when unknown (e.g. migrated from lastNotebook)
}

/** A notebook opened, but a supporting capability did not come up (see
 *  Backend.watchDegraded). `kind` stays open-ended so a newer backend can
 *  report a reason this build doesn't know about. */
export interface Degradation {
  kind: "watcher" | "asset-scope" | string;
  message: string;
}

/** What a recursive delete of a folder would remove (see Backend.folderContents). */
export interface FolderContents {
  notes: number;
  otherFiles: number;
  dirs: number;
}

/** How a delete removes its target. By default a note or folder moves to the
 *  OS trash. `permanent` removes it for good; the app sends it only after the
 *  user confirmed it because the trash failed (see TrashUnavailableError). */
export interface DeleteOptions {
  permanent?: boolean;
}

/** The OS trash refused the item (a network share, a Linux volume with no
 *  trash directory). Nothing was removed, so the caller may offer a permanent
 *  delete. The Tauri adapter turns the Rust "trash unavailable:" error into
 *  this class, and the mock throws it directly. */
export class TrashUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TrashUnavailableError";
  }
}

export function isTrashUnavailable(e: unknown): e is TrashUnavailableError {
  return e instanceof TrashUnavailableError;
}

export interface FileHit {
  id: string;
  path: string;
  title: string;
  tags: string[];
  pinned: boolean;
  score: number;
  positions: number[]; // UTF-16 code-unit indices into `path`
  titlePositions: number[]; // UTF-16 code-unit indices into `title`
}

export interface ContentHit {
  id: string;
  path: string;
  title: string;
  lineNumber: number;
  line: string;
  ranges: [number, number][]; // [start, end) UTF-16 code-unit offsets into `line`
}

export interface Backend {
  /** true when backed by the real Rust notebook (vs the in-memory mock). */
  readonly live: boolean;
  pickNotebook(): Promise<string | null>;
  openNotebook(path: string): Promise<NoteMeta[]>;
  currentNotebook(): Promise<string | null>;
  /** Recently-opened notebooks, most-recent first — drives the switcher. */
  listNotebooks(): Promise<NotebookRef[]>;
  /** Record that `path` was opened: move it to the front of the recents list. */
  rememberNotebook(path: string): Promise<void>;
  /** Drop a notebook from the recents list (e.g. its folder no longer exists). */
  removeRecentNotebook(path: string): Promise<void>;
  /** Create a new notebook folder `name` under `parent`; returns its path (then
   *  the caller opens it). The name is sanitized to one path segment. */
  createNotebook(parent: string, name: string): Promise<string>;
  listNotes(): Promise<NoteMeta[]>;
  readNote(path: string): Promise<NoteDoc>;
  /** Preview text from the in-memory notebook index; opening still uses readNote. */
  previewNote(path: string): Promise<NoteDoc>;
  saveNote(path: string, body: string): Promise<NoteMeta>;
  /** Rename a note's file so its slug matches its title. No-op (returns the current
   *  meta) when the filename already represents the title. */
  renameNote(path: string): Promise<NoteMeta>;
  /** Create a note, optionally inside a folder (`dir`; ""/undefined = the root). */
  createNote(title?: string, dir?: string): Promise<NoteMeta>;
  /** The notebook's folders: sorted relative dirs, empty folders included. */
  listFolders(): Promise<string[]>;
  /** Move a note into `dir` ("" = the notebook root), preserving the filename
   *  stem (a move is a location change, not a rename; destination collisions
   *  get the usual -N suffix). Moving into the note's current folder is a
   *  byte-free no-op returning the current meta. Returns the new meta — the
   *  id changes, callers must use the RETURNED meta, never compute the path. */
  moveNote(path: string, dir: string): Promise<NoteMeta>;
  /** Create a folder (nested paths allowed; each segment sanitized). Returns
   *  the canonical relative dir. An existing folder is an idempotent success. */
  createFolder(dir: string): Promise<string>;
  /** Rename a folder's LAST segment ("work/projects" + "archive" →
   *  "work/archive"); the subtree's note ids all change. Returns the new dir. */
  renameFolder(dir: string, name: string): Promise<string>;
  /** Dry run for deleteFolder: what a recursive delete of `dir` would remove
   *  (notes, other files incl. hidden, subfolders). The confirm dialog is
   *  built from this so the approved count is the destroyed count. */
  folderContents(dir: string): Promise<FolderContents>;
  /** Delete a folder RECURSIVELY (callers confirm with folderContents first),
   *  to the OS trash by default. Rejects with TrashUnavailableError, having
   *  removed nothing, when the trash refuses it. */
  deleteFolder(dir: string, opts?: DeleteOptions): Promise<void>;
  /** Copy a note to a "<title> copy" sibling (same directory, retitled so the two
   *  don't share a title); returns the new note's meta. */
  duplicateNote(path: string): Promise<NoteMeta>;
  /** Rename a note by setting its title — rewrites the title in the body and
   *  renames the file to the new slug. Title-based [[links]] follow. */
  retitleNote(path: string, title: string): Promise<NoteMeta>;
  /** Reveal a note's file in the OS file manager. Native only — a no-op in the mock. */
  revealNote(path: string): Promise<void>;
  /** Pin or unpin a note by rewriting its `pinned` frontmatter flag. Pinned notes
   *  sort first in the sidebar and in the finder's empty-query recents. Unpinning
   *  removes the key (and an emptied frontmatter block) rather than writing false. */
  setPinned(path: string, pinned: boolean): Promise<NoteMeta>;
  /** Delete a note, to the OS trash by default. Rejects with
   *  TrashUnavailableError, having removed nothing, when the trash refuses it.
   *  A note that is already gone is a success. */
  deleteNote(path: string, opts?: DeleteOptions): Promise<void>;
  /** A user opened this note (finder/sidebar/link/step — NOT watcher reloads).
   *  Feeds the frecency ranking in searchFiles; best-effort, fire-and-forget. */
  recordOpen(path: string): Promise<void>;
  searchFiles(query: string): Promise<FileHit[]>;
  searchContent(query: string, mode: GrepMode): Promise<ContentHit[]>;
  getConfig(): Promise<Partial<Config> | null>;
  setConfig(cfg: Config): Promise<void>;
  getLastNotebook(): Promise<string | null>;
  setLastNotebook(path: string): Promise<void>;
  /** Subscribe to external notebook changes (watcher); resolves to an unsubscribe fn. */
  watchNotebook(onChange: () => void): Promise<() => void>;
  /** Subscribe to "opened, but degraded" notices (watcher failed to start, asset
   *  scope not granted); resolves to an unsubscribe fn. The mock never fires it. */
  watchDegraded(onDegraded: (d: Degradation) => void): Promise<() => void>;
}
