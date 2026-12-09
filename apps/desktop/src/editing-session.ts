// editing-session.ts — the editing session: the deep module that owns the whole
// per-buffer editing loop (working/saved/dirty, autosave, open/save/quit, the
// config buffer kind, external reconcile, and the editor remount key) behind a
// small verb-set. Framework-free on purpose — it never imports React, so the
// orchestration that used to be smeared (and untested) across app.tsx is unit-
// testable in the node env. See editing-session.test.ts.
import { type Autosave, createAutosave } from "./autosave";
import type { Backend, NoteDoc, NoteMeta } from "./backend/types";
import { cleanError } from "./errors";
import { slugifyTitle, stemMatchesSlug } from "./links";

/** The synthetic id of the `~/.notesiderc` config buffer — a buffer kind, not a note. */
export const CONFIG_ID = "config";
const DEFAULT_AUTOSAVE_MS = 800;

export type BufferKind = "note" | "config";

/** Severity of a `notify` message — App renders errors as a danger-tinted toast. */
export type NotifyKind = "info" | "error";

/** Immutable read-model the editor + chrome render from. Stable by identity between mutations. */
export interface SessionSnapshot {
  status: "empty" | "note" | "config";
  kind: BufferKind | null;
  /** Note path, CONFIG_ID, or null (no buffer). */
  activeId: string | null;
  /** Last real note (drives `:q`-from-config and "reopen the last one"). Never CONFIG_ID. */
  lastNoteId: string | null;
  /** Note title, or "~/.notesiderc". */
  title: string | null;
  /** The editor's mount seed (note body or config text). */
  initialText: string;
  /** On-disk / last-applied baseline for the active buffer (the dirty baseline). */
  savedText: string;
  /** Note buffer: working !== saved (guards reconcile against clobbering edits). */
  dirty: boolean;
  /** 1-based cursor target on the next mount (0 = none). Always 0 for config. */
  gotoLine: number;
  /** Content identity for the `<Editor key>` — no vim/preview (App composes those). */
  editorKey: string;
  /** A just-created note: the editor's mount selects its title so typing
   *  replaces it. One-shot — cleared by the first edit, any other open, and a
   *  reload from disk, so a later remount (vim toggle) never re-selects it. */
  fresh: boolean;
}

export interface OpenOptions {
  /** The note was just created (New note, Mod-n, :new) — see SessionSnapshot.fresh. */
  fresh?: boolean;
}

export interface EditingSessionDeps {
  /** Read once at creation; must be stable. */
  backend: Pick<Backend, "readNote" | "saveNote" | "renameNote" | "listNotes" | "recordOpen">;
  /** Transient toast channel (App's flash): I/O failures + the "reloaded from disk" notice. */
  notify(message: string, kind?: NotifyKind): void;
  /** A config buffer was saved (`:w`) — App parses, applies, and persists. */
  onConfigApply(text: string): void;
  /** A note was persisted — App updates that row in the sidebar list in place. */
  onNoteSaved(meta: NoteMeta): void;
  /** A note's file was renamed to match its title (on explicit save) — App swaps the
   *  old sidebar row (`oldId`) for the new meta. The active buffer's id migrates here. */
  onNoteRenamed(oldId: string, meta: NoteMeta): void;
  /** An external change refreshed the whole list — App replaces the sidebar list. */
  onNotesChanged(notes: NoteMeta[]): void;
  /** Read once at creation. Default 800ms. */
  autosaveMs?: number;
}

export interface EditingSession {
  /** Synchronous, stable-by-identity between mutations (safe for useSyncExternalStore). */
  getSnapshot(): SessionSnapshot;
  /** Fires after every state mutation; returns an unsubscribe fn. */
  subscribe(listener: () => void): () => void;

  // ---- the 95% path ----
  /** Flush the outgoing buffer's queued save, read `id` from disk, swap to it. */
  open(id: string, line?: number, opts?: OpenOptions): Promise<void>;
  /** Editor typed: schedule an id-pinned autosave and recompute dirty (no-op for config). */
  change(text: string | (() => string), dirty?: boolean): void;
  /** `:w` / Mod-s: cancel the debounce and persist now (routes config to onConfigApply). */
  save(text: string): void;
  /** `:q`: close synchronously, returning the durability barrier for the abandoned buffer. */
  quit(): Promise<void>;

  // ---- rarer verbs ----
  /** Enter the config buffer with serialized text — an overlay; the note buffer is preserved. */
  openConfig(text: string): void;
  /** Watcher fired: refresh the list and non-clobberingly reload the active note.
   *  `isStale` (App's notebook-generation check) drops the result when a
   *  notebook switch landed while the IPC was in flight — the nav token can't
   *  serve here, since every open() bumps it. */
  reconcile(isStale?: () => boolean): Promise<void>;
  /** Reopen the last real note (EmptyState). */
  reopenLast(): void;
  /** Drop the active buffer and go empty (after a delete, no flush). */
  close(): void;
  /** Force-land any queued autosave; await it before reads that depend on it
   *  landing (e.g. a notebook switch must persist into the OLD notebook first). */
  flush(): Promise<void>;
  /** Drop any queued autosave without running it (before deleteNote, so it can't resurrect). */
  cancelAutosave(): Promise<void>;
  /** Resume a paused autosave after a destructive operation failed. */
  resumeAutosave(): void;
  /** The backend moved/renamed the buffer's file (move-to-folder, folder
   *  rename) — migrate its id in place. The rename-on-save tail without the
   *  IPC: repins any queued autosave, rewrites lastNoteId, and (only when the
   *  buffer is still active) activeId/title. No remount — editorKey excludes
   *  activeId, so the cursor survives. The caller patches the sidebar list. */
  migrateId(oldId: string, meta: NoteMeta): void;
  /** The backend deleted `id` (or a folder containing it) while it was the
   *  buffer parked under the config overlay or remembered after :q. Drop it so
   *  `:q`/reopenLast can't aim at a dead path. A no-op for unrelated ids and
   *  for the ACTIVE note (callers navigate away from that one instead). */
  forgetNote(id: string): void;
  /** A notebook switch is in flight: refuse every open() until released. The
   *  sidebar still lists the OLD notebook, and a note opened now would autosave
   *  its text into the new one after the backend swaps roots. */
  holdNavigation(): void;
  /** End a holdNavigation() (idempotent). The switch's token owner calls it
   *  on every exit, or open() stays a no-op for the rest of the session. */
  releaseNavigation(): void;
}

export function createEditingSession(deps: EditingSessionDeps): EditingSession {
  const { backend, notify, onConfigApply, onNoteSaved, onNoteRenamed, onNotesChanged } = deps;

  // ---- internal state (was App's scattered useState + activeIdRef/doSaveRef) ----
  let activeId: string | null = null; // note path | CONFIG_ID | null — the discriminant + note id
  let lastNoteId: string | null = null;
  let noteTitle: string | null = null;
  let noteInitial = ""; // mount seed: body read at open/reload time
  let noteSaved = ""; // dirty baseline
  // True only while noteSaved is text WE wrote (the editor's canonical
  // serialization). A disk read seeds raw bytes, which may be non-canonical.
  let savedIsOurs = false;
  let noteDirty = false;
  let fresh = false;
  let gotoLine = 0;
  let reloadNonce = 0;
  let navSeq = 0;
  let configText = "";
  let configSaved = "";
  let configKey = 0;
  let editSeq = 0;
  // Monotonic navigation guard. Every user navigation (open/openConfig/quit/close)
  // bumps this; an in-flight open()/reconcile() captures it and bails if it changed,
  // so a slow readNote can't resolve late and clobber a buffer the user has since
  // switched away from. (The mock backend resolves in order; the real IPC backend
  // can resolve out of order.)
  let loadToken = 0;
  let reconcileSeq = 0; // bumped per reconcile() so an older, slower read can't overwrite a newer one
  type SaveRequest = { id: string; text: string | (() => string); seq: number };
  let latestSaveRequest: SaveRequest | null = null;
  let autosavePausedFor: string | null = null;
  let navigationHeld = false; // holdNavigation(): a notebook switch is in flight

  const listeners = new Set<() => void>();

  function build(): SessionSnapshot {
    const isConfig = activeId === CONFIG_ID;
    const status = activeId === null ? "empty" : isConfig ? "config" : "note";
    return {
      status,
      kind: status === "empty" ? null : isConfig ? "config" : "note",
      activeId,
      lastNoteId,
      title: isConfig ? "~/.notesiderc" : noteTitle,
      initialText: isConfig ? configText : noteInitial,
      savedText: isConfig ? configSaved : noteSaved,
      dirty: noteDirty,
      gotoLine: isConfig ? 0 : gotoLine,
      // Deliberately NOT keyed on activeId: navSeq already bumps on every open, so
      // this stays unique per mount — while a rename-on-save (which changes activeId
      // but not navSeq) keeps the key stable, so the editor repoints without a
      // remount (no cursor jump).
      editorKey: isConfig ? `config-${configKey}` : `${gotoLine}:${reloadNonce}:${navSeq}`,
      fresh: !isConfig && fresh,
    };
  }
  let snapshot: SessionSnapshot = build();
  // All snapshot fields are primitive, so a shallow compare is exact. Skipping the
  // swap+notify when nothing observable changed keeps getSnapshot() referentially
  // stable (the useSyncExternalStore contract) and restores the per-keystroke
  // re-render bail-out that App's setActiveDirty(true) used to get for free.
  function same(a: SessionSnapshot, b: SessionSnapshot): boolean {
    return (
      a.status === b.status &&
      a.kind === b.kind &&
      a.activeId === b.activeId &&
      a.lastNoteId === b.lastNoteId &&
      a.title === b.title &&
      a.initialText === b.initialText &&
      a.savedText === b.savedText &&
      a.dirty === b.dirty &&
      a.gotoLine === b.gotoLine &&
      a.editorKey === b.editorKey &&
      a.fresh === b.fresh
    );
  }
  function commit() {
    const next = build();
    if (same(next, snapshot)) return;
    snapshot = next;
    for (const l of listeners) l();
  }

  function clearNoteBuffer() {
    activeId = null;
    noteTitle = null;
    noteInitial = "";
    noteSaved = "";
    savedIsOurs = false;
    noteDirty = false;
    fresh = false;
  }

  // The id-pinned note save (autosave timer + explicit :w). Mirrors App's doSaveNote:
  // bound to an explicit id, so a queued save can never write one note's text into
  // another after a switch; only touches the on-screen buffer if `id` is still active.
  // Resolves with the saved meta only when the write landed — rename-on-save gates on it.
  async function persistNote(id: string, text: string, seq = editSeq): Promise<NoteMeta | null> {
    if (!id || id === CONFIG_ID) return null;
    try {
      const meta = await backend.saveNote(id, text);
      onNoteSaved(meta);
      // The buffer this save belongs to is "current" while it's on screen OR
      // while it sits under the config overlay (activeId === CONFIG_ID but the
      // note buffer is preserved for :q). Skipping the overlay case would leave
      // the baseline stale, so :q would reseed the editor from pre-edit text and
      // the next autosave would overwrite the newer disk content.
      if (activeId === id || (activeId === CONFIG_ID && lastNoteId === id)) {
        noteSaved = text;
        savedIsOurs = true;
        // Keep the mount seed in lockstep with the baseline: a later remount
        // (vim toggle) must reseed from the last-saved text, not open-time text.
        noteInitial = text;
        // The title is derived from the body; the status bar, the Rename
        // prefill and the Delete confirm read it from here.
        noteTitle = meta.title;
        noteDirty = seq !== editSeq;
        if (!noteDirty) latestSaveRequest = null;
        commit();
      }
      return meta;
    } catch (e) {
      notify(`save failed: ${cleanError(e)}`, "error");
      return null;
    }
  }

  // All note mutations flow through one tail. This is the session-level barrier
  // for both autosaves and explicit save+rename operations, and prevents an older
  // write from landing after a newer one.
  let noteOperationTail: Promise<void> = Promise.resolve();
  function queueNoteOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = noteOperationTail.catch(() => {}).then(operation);
    noteOperationTail = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  // A queued note write reads its path from this record when it RUNS, not when
  // it was queued. migrateId() retargets every live record, so a write queued
  // before a rename-on-save (or a move) lands on the new path instead of
  // recreating the old file.
  type WriteTarget = { id: string };
  const liveTargets = new Set<WriteTarget>();
  function queueNoteWrite(
    id: string,
    write: (target: WriteTarget) => Promise<unknown>,
  ): Promise<void> {
    const target: WriteTarget = { id };
    liveTargets.add(target);
    return queueNoteOperation(async () => {
      try {
        await write(target);
      } finally {
        liveTargets.delete(target);
      }
    });
  }

  const autosaver: Autosave = createAutosave(
    // Returns the promise so flush() can await the write landing (open() orders
    // its read after it).
    (id, text, seq) => queueNoteWrite(id, (t) => persistNote(t.id, text, seq)),
    deps.autosaveMs ?? DEFAULT_AUTOSAVE_MS,
    {
      // The session queue above already serializes every note write. A second
      // queue inside the coordinator let a waiting autosave join this one AFTER
      // a later explicit save (disk ended on older text), and let
      // cancelAutosave() resolve while that autosave was still waiting.
      serialize: false,
      // The editor's serialize thunk threw: nothing was written, the buffer is
      // still dirty (the [+] is honest), and the user hears about it — the same
      // toast persistNote raises for a failed disk write.
      onMaterializeError: (_id, e) => notify(`save failed: ${cleanError(e)}`, "error"),
    },
  );

  async function flush(): Promise<void> {
    await autosaver.flush();
    await noteOperationTail;
  }

  // Explicit save (`:w` / Mod-s) only — never autosave, so a title being typed
  // doesn't churn the filesystem. After the body is on disk, ask the backend to
  // rename the file to match the title's slug (no-op when it already matches). The
  // active buffer's id migrates in place; because editorKey excludes activeId there
  // is no remount (cursor preserved).
  async function maybeRename(id: string, savedTitle: string): Promise<void> {
    if (!id || id === CONFIG_ID || activeId !== id) return; // switched away → skip
    // Pre-check with the meta the save just returned: when the filename already
    // represents the title (the common case), skip the rename IPC entirely. The
    // backend applies the same stem/slug rule, so this can't diverge.
    // The shared parity vectors keep links.ts and Rust's slugify aligned. Keep
    // this guard ASCII-only anyway: it makes the cheap client-side optimization
    // conservative if either implementation later expands Unicode handling.
    const stem = id.slice(id.lastIndexOf("/") + 1).replace(/\.md$/, "");
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7F]*$/.test(savedTitle) && stemMatchesSlug(stem, slugifyTitle(savedTitle))) {
      return;
    }
    let meta: NoteMeta;
    try {
      meta = await backend.renameNote(id);
    } catch (e) {
      notify(`rename failed: ${cleanError(e)}`, "error");
      return;
    }
    if (meta.id === id) return; // filename already matched the title
    migrateId(id, meta);
    onNoteRenamed(id, meta);
  }

  // Shared id-migration tail: rename-on-save and App's move/folder-rename flows
  // both land here after the backend produced a new id for the same content.
  function migrateId(oldId: string, meta: NoteMeta): void {
    if (meta.id === oldId) return;
    // A keystroke during the backend round-trip queued an autosave pinned to the
    // old path — re-target it so it can't recreate the moved-away file on disk.
    autosaver.repin(oldId, meta.id);
    // ...and every write already handed to the session queue but not yet run.
    for (const t of liveTargets) if (t.id === oldId) t.id = meta.id;
    if (latestSaveRequest?.id === oldId) latestSaveRequest.id = meta.id;
    if (lastNoteId === oldId) lastNoteId = meta.id;
    if (activeId === oldId) {
      // Only the still-active buffer migrates its id/title; if the user switched
      // away mid-operation, the new buffer's title must not be clobbered.
      activeId = meta.id;
      noteTitle = meta.title;
    }
    commit();
  }

  // migrateId's destructive twin: the note is gone, not relocated. Only the HELD
  // buffer (under the config overlay, or remembered after :q) lands here — the
  // active note is handled by the caller navigating away from it.
  function forgetNote(id: string): void {
    if (!id || id === CONFIG_ID || activeId === id) return;
    if (lastNoteId !== id) return;
    lastNoteId = null;
    if (latestSaveRequest?.id === id) latestSaveRequest = null;
    // The preserved note buffer is the deleted note's; empty it so a :q from the
    // overlay lands on the empty state instead of reseeding a vanished file.
    noteTitle = null;
    noteInitial = "";
    noteSaved = "";
    savedIsOurs = false;
    noteDirty = false;
    commit();
  }

  async function open(id: string, line = 0, opts: OpenOptions = {}): Promise<void> {
    // A notebook switch is in flight: the sidebar still lists the old notebook,
    // and an open now would autosave its text into the new one.
    if (navigationHeld) return;
    const token = ++loadToken; // claimed BEFORE the flush await so :q can supersede us
    let doc: NoteDoc;
    for (let rereads = 0; ; rereads++) {
      // Land the outgoing buffer's queued save BEFORE reading the next — awaited,
      // or a same-note reopen could read pre-flush bytes and seed a stale buffer.
      await flush();
      if (token !== loadToken) return; // user navigated away during the flush
      const seqBeforeRead = editSeq;
      try {
        doc = await backend.readNote(id);
      } catch (e) {
        if (token === loadToken) notify(`couldn't open note: ${cleanError(e)}`, "error"); // deleted under us — prior buffer intact
        return;
      }
      if (token !== loadToken) return; // a newer navigation superseded this open
      // The user typed into THIS note while we were reading it (e.g. a grep jump
      // within the open note). The read is older than their edit; land the edit
      // and read again, or the remount below shows pre-edit text over newer disk.
      // Bounded: after 3 extra rounds, proceed with the last read. A paused
      // note (pin/delete in flight) deliberately discards those keystrokes.
      if (activeId === id && editSeq !== seqBeforeRead && autosavePausedFor !== id && rereads < 3) {
        continue;
      }
      break;
    }
    // A USER navigation landed (open() is never called by the watcher — reconcile
    // reads directly) — feed the frecency ranking. Best-effort, fire-and-forget.
    void Promise.resolve(backend.recordOpen(id)).catch(() => {});
    noteInitial = doc.body;
    noteSaved = doc.body;
    savedIsOurs = false;
    noteDirty = false;
    noteTitle = doc.title;
    activeId = id;
    fresh = !!opts.fresh;
    // A successful navigation discards edits captured while autosave was
    // paused (a failed delete/pin calls resumeAutosave() instead). Lifted only
    // now, once the next buffer is installed: until then the OLD editor is
    // still mounted, and a keystroke there must not write the deleted/pinned
    // note back. A failed read above leaves the pause in place for the same
    // reason — the old buffer is still on screen.
    autosavePausedFor = null;
    latestSaveRequest = null;
    lastNoteId = id;
    gotoLine = line;
    // bump every open so re-opening the SAME note at the SAME line still remounts
    // the editor (the goto-line jump only runs on mount) — e.g. a re-open at a
    // grep hit's line.
    navSeq += 1;
    commit();
  }

  // Serializes only on a clean report (an undo back to the saved doc), never
  // on an ordinary keystroke — see AGENTS.md's "no serialization on the typing path".
  const materialize = (text: string | (() => string)): string =>
    typeof text === "function" ? text() : text;
  // A serializer throw counts as "differs": the save is scheduled and the
  // autosaver's onMaterializeError reports the failure when it runs.
  const differsFromSaved = (text: string | (() => string)): boolean => {
    try {
      return materialize(text) !== noteSaved;
    } catch {
      return true;
    }
  };
  const writePendingFor = (id: string): boolean => {
    for (const t of liveTargets) if (t.id === id) return true;
    return false;
  };

  function change(text: string | (() => string), dirty?: boolean): void {
    if (activeId === null || activeId === CONFIG_ID) return; // config never autosaves
    // The first edit spends the fresh-note title selection (committed below
    // with the dirty flip, so it costs no extra render).
    fresh = false;
    const seq = ++editSeq;
    const nextDirty = dirty ?? (typeof text === "function" ? text() : text) !== noteSaved;
    if (nextDirty) {
      latestSaveRequest = { id: activeId, text, seq };
      if (autosavePausedFor !== activeId) {
        autosaver.schedule(activeId, text, seq); // pinned to the buffer being edited
      }
    } else if (writePendingFor(activeId) || (savedIsOurs && differsFromSaved(text))) {
      // The text comparison is only meaningful against text we wrote: a raw
      // disk baseline can differ from the canonical thunk on an untouched note.
      // The editor's clean baseline lags an in-flight save: it says "clean"
      // because the doc equals the last save IT saw land, but a newer write
      // is still on its way (or already landed). Save the reverted text like
      // any edit, or disk keeps the text the user just undid.
      latestSaveRequest = { id: activeId, text, seq };
      if (autosavePausedFor !== activeId) autosaver.schedule(activeId, text, seq);
      noteDirty = true;
      commit();
      return;
    } else {
      autosaver.cancel(); // undo-to-saved should not land a redundant autosave
      latestSaveRequest = null;
    }
    noteDirty = nextDirty;
    commit();
  }

  function save(text: string): void {
    if (activeId === CONFIG_ID) {
      // No autosaver call here: the pending autosave belongs to the note held
      // under the overlay, and cancelling it dropped that note's last edit.
      configSaved = text;
      onConfigApply(text);
      commit();
    } else if (activeId) {
      autosaver.cancel(); // kill any pending debounce racing this explicit save
      if (autosavePausedFor === activeId) {
        // A delete/pin/move of this note is in flight. Keep the edit for
        // resumeAutosave() (the failure path) instead of writing now: a write
        // here would recreate a deleted file or write pre-pin text over a pin.
        latestSaveRequest = { id: activeId, text, seq: editSeq };
        return;
      }
      // Capture the edit sequence NOW: the queued operation may run after a
      // further keystroke, and reading editSeq at run time would make persistNote
      // compare the sequence against itself — wrongly clearing `dirty` while the
      // working text is newer than what this save is writing.
      const seq = editSeq;
      // Rename only after the write LANDED — a failed save must not trigger a
      // rename derived from the stale on-disk content. The path is read from the
      // write target when the write RUNS: a previous save's rename may land first.
      void queueNoteWrite(activeId, async (t) => {
        const meta = await persistNote(t.id, text, seq);
        if (meta) await maybeRename(t.id, meta.title);
      });
    }
  }

  async function quit(): Promise<void> {
    autosavePausedFor = null;
    latestSaveRequest = null;
    loadToken += 1; // a pending open resolving after :q must not re-open
    if (activeId === CONFIG_ID) {
      activeId = lastNoteId && lastNoteId !== CONFIG_ID ? lastNoteId : null;
      commit();
    } else {
      clearNoteBuffer();
      commit();
    }
    await flush(); // the UI closes immediately; callers can await durable completion
  }

  function openConfig(text: string): void {
    loadToken += 1; // supersede any in-flight open
    configText = text;
    configSaved = text;
    configKey += 1;
    fresh = false; // :q back to the note must not re-select its title
    // The note under the overlay may have an edit still debouncing. Seed its
    // remount with that edit, or :q shows the older text while the pending
    // autosave writes the newer one underneath (screen ≠ disk, buffer "clean").
    // This serializes once per config open, never on the typing path.
    if (activeId !== null && activeId !== CONFIG_ID && latestSaveRequest?.id === activeId) {
      try {
        const t = latestSaveRequest.text;
        noteInitial = typeof t === "function" ? t() : t;
      } catch {
        // A serializer failure surfaces when the autosave runs; keep the old seed.
      }
    }
    activeId = CONFIG_ID; // overlay — the note buffer underneath is preserved for :q
    commit();
  }

  async function reconcile(isStale: () => boolean = () => false): Promise<void> {
    const token = loadToken; // reactive: bail if the user navigates mid-scan
    const myReconcile = ++reconcileSeq; // this call is now the latest reconcile
    let list: NoteMeta[];
    try {
      list = await backend.listNotes();
    } catch {
      return;
    }
    if (myReconcile !== reconcileSeq) return; // a newer reconcile superseded us
    if (isStale()) return; // the list belongs to a notebook that is no longer open
    onNotesChanged(list); // sidebar refresh is independent of the active buffer
    if (token !== loadToken) return; // user navigated during the scan
    // The buffer to reconcile: the open note, or — while the config overlay is
    // up — the note parked under it. Skipping the held note used to let :q
    // reseed the editor from pre-overlay text and report it clean, so the next
    // keystroke autosaved stale text over an external edit.
    const underOverlay = activeId === CONFIG_ID;
    const id = underOverlay ? lastNoteId : activeId;
    if (id === null || id === CONFIG_ID) return;
    if (!list.some((n) => n.id === id)) {
      if (noteDirty) {
        // A transient scan/read failure is indistinguishable from an external
        // delete. Never discard the only in-memory copy of unsaved work.
        notify("note unavailable on disk; unsaved buffer preserved", "error");
        return;
      }
      if (underOverlay) forgetNote(id); // :q lands on the empty state, not a dead path
      else {
        clearNoteBuffer(); // the active note vanished out from under us
        if (lastNoteId === id) lastNoteId = null; // nothing left to reopen
        commit();
      }
      return;
    }
    if (noteDirty) return; // never clobber unsaved edits
    const seqAtRead = editSeq;
    const savedAtRead = noteSaved;
    try {
      const doc = await backend.readNote(id);
      // Bail if the user navigated (token) OR the active buffer changed (id) during
      // the read — otherwise a late resolve would seed the wrong buffer with this
      // note's body, and the next keystroke would autosave it into the wrong file.
      // ...and bail if a newer reconcile started: its read is at least as fresh,
      // so this older/slower read must not overwrite the buffer with staler content.
      // ...and bail if an edit or a landed save happened during the read: this
      // read predates it and must not reseed the buffer (the buffer can be clean
      // again by now, yet the read holds the pre-save body).
      if (
        token !== loadToken ||
        (underOverlay ? lastNoteId !== id || activeId !== CONFIG_ID : activeId !== id) ||
        noteDirty ||
        editSeq !== seqAtRead ||
        noteSaved !== savedAtRead ||
        myReconcile !== reconcileSeq ||
        isStale()
      )
        return;
      if (doc.body !== noteSaved) {
        noteInitial = doc.body;
        noteSaved = doc.body;
        savedIsOurs = false;
        noteTitle = doc.title;
        fresh = false;
        // Under the overlay the editor shows `config-N`, so there is nothing to
        // remount and nothing the user did to explain a toast — `:q` reseeds
        // from the refreshed noteInitial by itself.
        if (!underOverlay) {
          reloadNonce += 1; // remount so the editor reseeds from disk
          notify("reloaded from disk");
        }
        commit();
      }
    } catch {
      // transient external read glitch — the next watcher event retries.
    }
  }

  function reopenLast(): void {
    if (lastNoteId) void open(lastNoteId);
  }

  function close(): void {
    autosavePausedFor = null;
    latestSaveRequest = null;
    loadToken += 1; // supersede any in-flight open
    clearNoteBuffer();
    commit();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open,
    change,
    save,
    quit,
    openConfig,
    reconcile,
    reopenLast,
    close,
    flush,
    async cancelAutosave() {
      autosavePausedFor = activeId && activeId !== CONFIG_ID ? activeId : null;
      autosaver.cancel();
      // A timer-fired write cannot be cancelled. Let it land before a delete so
      // it cannot recreate the file after deleteNote removes it.
      await noteOperationTail;
    },
    resumeAutosave() {
      const request = latestSaveRequest;
      autosavePausedFor = null;
      if (request) autosaver.schedule(request.id, request.text, request.seq);
    },
    migrateId,
    forgetNote,
    holdNavigation() {
      navigationHeld = true;
    },
    releaseNavigation() {
      navigationHeld = false;
    },
  };
}
