import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { load, type Store } from "@tauri-apps/plugin-store";
import type { Config } from "../settings";
import {
  type Backend,
  type ContentHit,
  type Degradation,
  type FileHit,
  type FolderContents,
  type NoteDoc,
  type NoteMeta,
  type NotebookRef,
  TrashUnavailableError,
} from "./types";

let storeP: Promise<Store> | null = null;
const store = () => (storeP ??= load("noteside.json", { autoSave: true, defaults: {} }));

const RECENTS_CAP = 20;

/** Display name for a notebook: its folder's basename (trailing slashes stripped). */
function notebookName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** The recents list, migrating a pre-list `lastNotebook` into it on first read. */
async function readNotebooks(s: Store): Promise<NotebookRef[]> {
  const list = (await s.get<NotebookRef[]>("notebooks")) ?? [];
  if (list.length) return list;
  const last = await s.get<string>("lastNotebook");
  return last ? [{ path: last, name: notebookName(last), lastOpened: 0 }] : [];
}

// The recents list is a read-modify-write on ONE store key. Two overlapping
// notebook switches (or a failed-open cleanup racing a remember) interleaved
// their read→write cycles and dropped an entry — every write goes through this
// tail so each one reads what the previous one wrote (app.tsx's configWriteTail
// is the same pattern for the config key).
let notebooksTail: Promise<void> = Promise.resolve();
function queueNotebooksWrite(run: () => Promise<void>): Promise<void> {
  const next = notebooksTail.then(run, run);
  notebooksTail = next.catch(() => {});
  return next;
}

/** The message prefix of Rust's AppError::TrashUnavailable (error.rs). */
const TRASH_UNAVAILABLE = "trash unavailable:";

/** Run a delete command and turn the trash-refused error into its typed class,
 *  so callers never match error strings. */
async function deleting(cmd: string, args: Record<string, unknown>): Promise<void> {
  try {
    await invoke<void>(cmd, args);
  } catch (e) {
    const msg = typeof e === "string" ? e : e instanceof Error ? e.message : "";
    if (msg.startsWith(TRASH_UNAVAILABLE)) {
      throw new TrashUnavailableError(msg.slice(TRASH_UNAVAILABLE.length).trim());
    }
    throw e;
  }
}

/** Real backend: talks to the Rust notebook over Tauri IPC; settings via the store plugin. */
export const tauriBackend: Backend = {
  live: true,
  async pickNotebook() {
    const res = await openDialog({ directory: true, multiple: false, title: "Open a notebook" });
    return typeof res === "string" ? res : null;
  },
  openNotebook: (path) => invoke<NoteMeta[]>("open_notebook", { path }),
  createNotebook: (parent, name) => invoke<string>("create_notebook", { parent, name }),
  currentNotebook: () => invoke<string | null>("current_notebook"),
  async listNotebooks() {
    return await readNotebooks(await store());
  },
  rememberNotebook: (path) =>
    queueNotebooksWrite(async () => {
      const s = await store();
      const list = await readNotebooks(s);
      const next = [
        { path, name: notebookName(path), lastOpened: Date.now() },
        ...list.filter((n) => n.path !== path),
      ].slice(0, RECENTS_CAP);
      await s.set("notebooks", next);
    }),
  removeRecentNotebook: (path) =>
    queueNotebooksWrite(async () => {
      const s = await store();
      const list = await readNotebooks(s);
      await s.set(
        "notebooks",
        list.filter((n) => n.path !== path),
      );
    }),
  listNotes: () => invoke<NoteMeta[]>("list_notes"),
  readNote: (path) => invoke<NoteDoc>("read_note", { path }),
  previewNote: (path) => invoke<NoteDoc>("preview_note", { path }),
  saveNote: (path, body) => invoke<NoteMeta>("save_note", { path, body }),
  renameNote: (path) => invoke<NoteMeta>("rename_note", { path }),
  createNote: (title, dir) =>
    invoke<NoteMeta>("create_note", { title: title ?? null, dir: dir ?? null }),
  listFolders: () => invoke<string[]>("list_folders"),
  moveNote: (path, dir) => invoke<NoteMeta>("move_note", { path, dir }),
  createFolder: (dir) => invoke<string>("create_folder", { dir }),
  renameFolder: (dir, name) => invoke<string>("rename_folder", { dir, name }),
  folderContents: (dir) => invoke<FolderContents>("folder_contents_of", { dir }),
  deleteFolder: (dir, opts) =>
    deleting("delete_folder", { dir, permanent: opts?.permanent ?? false }),
  duplicateNote: (path) => invoke<NoteMeta>("duplicate_note", { path }),
  retitleNote: (path, title) => invoke<NoteMeta>("retitle_note", { path, title }),
  revealNote: (path) => invoke<void>("reveal_note", { path }),
  setPinned: (path, pinned) => invoke<NoteMeta>("set_note_pinned", { path, pinned }),
  deleteNote: (path, opts) =>
    deleting("delete_note", { path, permanent: opts?.permanent ?? false }),
  recordOpen: (path) => invoke<void>("record_open", { path }),
  searchFiles: (query) => invoke<FileHit[]>("search_files", { query }),
  searchContent: (query, mode) => invoke<ContentHit[]>("search_content", { query, mode }),
  async getConfig() {
    return (await (await store()).get<Config>("config")) ?? null;
  },
  async setConfig(cfg) {
    await (await store()).set("config", cfg);
  },
  async getLastNotebook() {
    return (await (await store()).get<string>("lastNotebook")) ?? null;
  },
  async setLastNotebook(path) {
    await (await store()).set("lastNotebook", path);
  },
  async watchNotebook(onChange) {
    return await listen("notebook:changed", () => onChange());
  },
  async watchDegraded(onDegraded) {
    return await listen<Degradation>("notebook:degraded", (e) => onDegraded(e.payload));
  },
};
