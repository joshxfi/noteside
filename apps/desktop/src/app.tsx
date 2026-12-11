// app.tsx — window chrome, notebook sidebar, editor + finder + settings orchestration.
import {
  Component,
  lazy,
  memo,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  IconAdjustmentsHorizontal,
  IconBooks,
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconFolder,
  IconFolderOpen,
  IconFolderPlus,
  IconLayoutSidebar,
  IconPinned,
  IconPinnedOff,
  IconPlus,
  IconSearch,
  IconSquareChevronRight,
} from "@tabler/icons-react";
import { backend, type FolderContents, isTrashUnavailable, type NoteMeta } from "./backend";
import { TRASH } from "./trash-name";
import type { AppCommand } from "./editor/commands";
import { BrandMark } from "./components/brand-mark";
import { Finder } from "./components/finder";
import { SettingsPanel } from "./components/settings-panel";
import { CommandPalette } from "./components/command-palette";
import { CommandSearch } from "./components/command-search";
import { Cheatsheet } from "./components/cheatsheet";
import { ConfirmDialog } from "./components/confirm-dialog";
import { ContextMenu } from "./components/context-menu";
import { PromptDialog } from "./components/prompt-dialog";
import { NotebookSwitcher } from "./components/notebook-switcher";
import { Onboarding } from "./components/onboarding";
import { scrollRowIntoView } from "./components/list-nav";
import {
  cheatsheetCommands,
  type ChordOverrides,
  chordLabel,
  COMMAND_BY_ID,
  type Command,
  effectiveChord,
  leaderCommands,
  paletteCommands,
  withChordOverrides,
} from "./editor/commands";
import {
  clampLineWidth,
  clampSidebarWidth,
  CONFIG_DEFAULTS,
  type Config,
  fontStack,
  isFirstLaunch,
  lineWidthCss,
  parseConfig,
  serializeConfig,
  unrecognizedDirectives,
} from "./settings";
import {
  applyThemeVars,
  bootMirror,
  choiceFromBootMirror,
  effectiveTheme,
  resolveConcreteThemeId,
  resolveThemeId,
  SYSTEM_THEME,
} from "./themes";
import { usePrefersDark } from "./use-prefers-dark";
import { ThemePicker, type ThemeSlot } from "./components/theme-picker";
import { openExternal } from "./open-external";
import { cleanError } from "./errors";
import type { NotifyKind } from "./editing-session";
import { useEditingSession } from "./use-editing-session";
import { useGlobalChords } from "./use-global-chords";
import { isTauri } from "./use-window-controls";
import { useAppVersion } from "./use-app-version";
import { checkForUpdate, dueForCheck, isNewer, type UpdateCheck } from "./check-update";
import { installUpdate, type InstallState } from "./self-update";
import { disposeNativeMenus, showFolderContextMenu, showNoteContextMenu } from "./native-menu";
import { sanitizeChordOverrides } from "./shortcut";
import {
  adjacentSurvivor,
  allDirs,
  buildSidebarRows,
  folderDeleteSummary,
  initialCursor,
  insertMeta,
  metaOrder,
  noteDir,
  recoverCursor,
  relTime,
  rewritePrefix,
  rowIndexOf,
  sameMetaList,
  type SidebarRow,
  sidebarRowDomId,
  sidebarRowKey,
  stepVisibleNote,
  treeKey,
  typeAheadMatch,
} from "./note-groups";
import { MovePicker } from "./components/move-picker";

// The editor chunk (Tiptap + ProseMirror) is the parse-heavy part of the bundle.
// Loading it lazily keeps it off the first-paint path; kicking the import at
// module scope starts the (local, fast) fetch immediately, so it's ready by the
// time a note opens.
const editorChunk = import("./editor/editor");
editorChunk.catch(() => {}); // rejection surfaces via EditorBoundary at render, not as an unhandled event
const Editor = lazy(() => editorChunk.then((m) => ({ default: m.Editor })));

// Suspense catches loading, not failure — without this, a chunk-load error
// (corrupt/partial install) would unmount the whole app to a blank window.
class EditorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="av-empty">
        <div className="av-empty-title">The editor failed to load</div>
        <div className="av-empty-sub">
          This usually means a damaged install.{" "}
          <button className="av-link" onClick={() => location.reload()}>
            Reload
          </button>{" "}
          or reinstall Noteside.
        </div>
      </div>
    );
  }
}

const AUTOSAVE_MS = 800;

// The theme mirror the index.html boot script paints from before the config
// store loads (kills the light-flash for dark/base16 users). Written by the
// config-apply effect; read here to seed the initial cfg so the first React
// render agrees with the boot script instead of undoing it.
const BOOT_THEME_KEY = "noteside:boot-theme";

function bootConfig(): Config {
  try {
    const raw = localStorage.getItem(BOOT_THEME_KEY);
    // The slots come along too: a system user's first render must not apply
    // (and re-mirror) the default slots over what the head script painted.
    const choice = choiceFromBootMirror(raw ? JSON.parse(raw) : null);
    if (choice) return { ...CONFIG_DEFAULTS, ...choice };
  } catch {
    /* corrupt mirror — defaults */
  }
  return CONFIG_DEFAULTS;
}

// The automatic update check throttles to once/24h by remembering the last check
// in localStorage (client-only machine state — the boot-theme mirror precedent,
// not the config file). `latest` is the last-fetched release tag (or the running
// version when up-to-date), re-evaluated against the current version on restore
// so the badge clears itself after the user updates.
const UPDATE_CACHE_KEY = "noteside:update";
interface UpdateCache {
  ts: number;
  latest: string;
}
function readUpdateCache(): UpdateCache | null {
  try {
    const raw = localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<UpdateCache>;
    if (typeof c.ts === "number" && typeof c.latest === "string")
      return { ts: c.ts, latest: c.latest };
  } catch {
    /* corrupt / unavailable — treat as never-checked */
  }
  return null;
}
function writeUpdateCache(c: UpdateCache): void {
  try {
    localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify(c));
  } catch {
    /* private mode / quota — the check just re-runs next launch */
  }
}

// The note each notebook had open last, so reopening the notebook (launch, a
// switch back) lands where the user left off. Machine state in localStorage,
// like the folder-collapse set: never the config file.
const lastNoteKey = (notebook: string) => `noteside:last-note:${notebook}`;
function readLastNote(notebook: string): string | null {
  try {
    return localStorage.getItem(lastNoteKey(notebook));
  } catch {
    return null;
  }
}

// Tooltips and hints show the chord the user actually has: a `bind` override,
// the platform's modifier glyphs, or nothing at all for an unbound command.
/** A command's current chord as a label ("⌘P", "Ctrl+P"); "" when unbound. */
function shortcutFor(id: string, chords?: ChordOverrides): string {
  const c = COMMAND_BY_ID[id];
  const chord = c ? effectiveChord(c, chords) : undefined;
  return chord ? chordLabel(chord) : "";
}
/** "search (⌘P)", or plain "search" when the command has no chord. */
function tip(label: string, id: string, chords?: ChordOverrides): string {
  const keys = shortcutFor(id, chords);
  return keys ? `${label} (${keys})` : label;
}

type Status = "boot" | "no-notebook" | "ready";

/** A notebook path's folder name, for toasts ("/Users/me/Notes" → "Notes"). */
function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
type FinderMode = "all" | "files" | "content";

// Landing-demo-only chrome (the native app shows the OS traffic lights instead
// and never renders this — see the !isTauri() gate at the render site). Red
// stands in for "close" by closing the note buffer; amber/green are inert.
function TrafficLights({ onCloseNote }: { onCloseNote: () => void }) {
  return (
    <div className="av-lights">
      <button className="av-dot red" onClick={onCloseNote} aria-label="close" />
      <span className="av-dot amber" />
      <span className="av-dot green" />
    </div>
  );
}

// The keyboard path to a row's menu: the ContextMenu key, or Shift-F10. Both
// open it at the row itself. Chromium then ALSO fires a native `contextmenu`
// at the focused row; swallowing that echo keeps one keypress to one menu (in
// Tauri a second native popup would stack on the first).
let keyboardMenuAt = -Infinity;
function isMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
}
function openedFromKeyboard(): void {
  keyboardMenuAt = performance.now();
}
function isKeyboardMenuEcho(): boolean {
  return performance.now() - keyboardMenuAt < 500;
}

// Past this many notes the list is virtualized (only visible rows mount); below
// it the plain flex list renders verbatim, so typical notebooks are untouched.
const VIRTUAL_THRESHOLD = 100;

// Memoized so an autosave landing (which replaces one meta in the list) or a
// toast re-renders 1 row, not all of them. `top` is a primitive (the virtual
// offset) so the memo compare stays shallow; `now` ticks once a minute to keep
// the relative timestamps honest.
const NoteRow = memo(function NoteRow({
  note,
  active,
  onPick,
  onContext,
  onTogglePin,
  onRename,
  now,
  top,
  index,
  measureRef,
}: {
  note: NoteMeta;
  active: boolean;
  onPick: (id: string) => void;
  onContext: (id: string, title: string, pinned: boolean, x: number, y: number) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onRename: (id: string, title: string) => void;
  now: number;
  top?: number;
  index?: number;
  measureRef?: (el: HTMLElement | null) => void;
}) {
  // A <div>, not a <button>: the hover-revealed action buttons live inside the
  // row, and interactive content is invalid inside a <button>. The reveal is
  // CSS-only (.av-item:hover) so pointer motion never re-renders the memo'd row.
  // Rows are tree items, not tab stops: the list itself holds focus and points
  // aria-activedescendant at the keyboard cursor's row (useSidebarTree), so a
  // virtualized row that isn't mounted never has to hold focus.
  const dir = noteDir(note.path);
  return (
    <div
      ref={measureRef}
      id={sidebarRowDomId(note.id)}
      data-index={index}
      data-id={note.id}
      data-dir={dir}
      role="treeitem"
      aria-level={dir ? 2 : 1}
      aria-selected={active}
      aria-label={note.title}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, note.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={"av-item" + (active ? " is-active" : "") + (dir ? " is-nested" : "")}
      aria-current={active ? "page" : undefined}
      onClick={() => onPick(note.id)}
      onDoubleClick={(e) => {
        // a double-click on the hover actions must not read as rename-the-row
        if ((e.target as Element).closest(".av-item-actions")) return;
        onRename(note.id, note.title);
      }}
      onContextMenu={(e) => {
        e.preventDefault(); // suppress the WebView's menu; ours pops instead
        if (isKeyboardMenuEcho()) return;
        onContext(note.id, note.title, note.pinned, e.clientX, e.clientY);
      }}
      style={
        top === undefined
          ? undefined
          : {
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${top}px)`,
            }
      }
    >
      <span className="av-item-main">
        <span className="av-item-title">
          <span className="av-item-titletext" title={note.title}>
            {note.title}
          </span>
          {note.pinned && <IconPinned className="av-item-pin" size={11} aria-label="pinned" />}
        </span>
        <span className="av-item-meta" title={new Date(note.updated).toLocaleString()}>
          {note.tags[0] ? `${note.tags[0]} · ` : ""}
          {relTime(note.updated, now)}
        </span>
      </span>
      <span className="av-item-actions">
        <button
          type="button"
          tabIndex={-1}
          className="av-item-act"
          title={note.pinned ? "unpin" : "pin"}
          aria-label={note.pinned ? "unpin note" : "pin note"}
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin(note.id, note.pinned);
          }}
        >
          {note.pinned ? (
            <IconPinnedOff size={13} aria-hidden="true" />
          ) : (
            <IconPinned size={13} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          tabIndex={-1}
          className="av-item-act"
          title="note actions"
          aria-label="note actions"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            onContext(note.id, note.title, note.pinned, r.left, r.bottom + 4);
          }}
        >
          <IconDots size={13} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
});

// A folder group header: chevron · folder icon (open/closed) · name · count.
// The chevron rotation and the hover-revealed kebab are CSS-driven (no per-row
// state — the pointer-affordance perf rule); the whole row toggles collapse,
// right-click (or the kebab) opens the folder menu, and the keys (Enter, Space,
// the arrows, the menu key) arrive through the list's tree handler. `here`
// marks the OPEN note's folder (the name takes the accent — a
// "where am I" cue that survives scrolling the note itself out of view).
// `data-dir` doubles as the drop target for the note drag-and-drop below.
const FolderRow = memo(function FolderRow({
  dir,
  collapsed,
  here,
  onToggle,
  onContext,
  top,
  index,
  measureRef,
}: {
  dir: string;
  collapsed: boolean;
  here: boolean;
  onToggle: (dir: string) => void;
  onContext: (dir: string, x: number, y: number) => void;
  top?: number;
  index?: number;
  measureRef?: (el: HTMLElement | null) => void;
}) {
  return (
    <div
      ref={measureRef}
      id={sidebarRowDomId("d:" + dir)}
      data-index={index}
      data-dir={dir}
      role="treeitem"
      aria-level={1}
      aria-expanded={!collapsed}
      aria-label={dir}
      className={"av-grouphead" + (collapsed ? "" : " is-open") + (here ? " is-here" : "")}
      onClick={() => onToggle(dir)}
      onContextMenu={(e) => {
        e.preventDefault();
        if (isKeyboardMenuEcho()) return;
        onContext(dir, e.clientX, e.clientY);
      }}
      style={
        top === undefined
          ? undefined
          : {
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${top}px)`,
            }
      }
    >
      <IconChevronRight className="av-chev" size={12} aria-hidden="true" />
      {collapsed ? (
        <IconFolder className="av-group-icon" size={14} aria-hidden="true" />
      ) : (
        <IconFolderOpen className="av-group-icon" size={14} aria-hidden="true" />
      )}
      <span className="av-group-name" title={dir}>
        {dir}
      </span>
      <span className="av-item-actions">
        <button
          type="button"
          tabIndex={-1}
          className="av-item-act"
          title="folder actions"
          aria-label="folder actions"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            onContext(dir, r.left, r.bottom + 4);
          }}
        >
          <IconDots size={13} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
});

// The hairline between the last folder group and the loose root notes. A row
// (not a CSS margin) so the row model stays exhaustive; data-dir="" makes it a
// root drop target like the empty space around it. Hidden from the tree's
// accessibility model (a separator isn't a valid tree child); the keyboard
// cursor skips it.
function DividerRow({
  top,
  index,
  measureRef,
}: {
  top?: number;
  index?: number;
  measureRef?: (el: HTMLElement | null) => void;
}) {
  return (
    <div
      ref={measureRef}
      data-index={index}
      data-dir=""
      role="none"
      aria-hidden="true"
      className="av-divider"
      style={
        top === undefined
          ? undefined
          : {
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${top}px)`,
            }
      }
    />
  );
}

// One bundle for everything a sidebar row needs; the callbacks are stable in
// App (useCallback + latest-refs), so only `now`'s minute tick and `activeId`
// changes re-render the memoized rows.
interface RowHandlers {
  activeId: string | null;
  onPick: (id: string) => void;
  onContext: (id: string, title: string, pinned: boolean, x: number, y: number) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onRename: (id: string, title: string) => void;
  onToggleFolder: (dir: string) => void;
  onFolderContext: (dir: string, x: number, y: number) => void;
  now: number;
}

// Row keys are unique across kinds (see note-groups.ts).
const rowKey = sidebarRowKey;

function renderRow(
  r: SidebarRow,
  h: RowHandlers,
  v?: { index: number; top: number; measureRef: (el: HTMLElement | null) => void },
) {
  if (r.kind === "folder") {
    return (
      <FolderRow
        key={rowKey(r)}
        dir={r.dir}
        collapsed={r.collapsed}
        here={!!h.activeId && noteDir(h.activeId) === r.dir}
        onToggle={h.onToggleFolder}
        onContext={h.onFolderContext}
        top={v?.top}
        index={v?.index}
        measureRef={v?.measureRef}
      />
    );
  }
  if (r.kind === "divider") {
    return <DividerRow key="divider" top={v?.top} index={v?.index} measureRef={v?.measureRef} />;
  }
  return (
    <NoteRow
      key={r.note.id}
      note={r.note}
      active={r.note.id === h.activeId}
      onPick={h.onPick}
      onContext={h.onContext}
      onTogglePin={h.onTogglePin}
      onRename={h.onRename}
      now={h.now}
      top={v?.top}
      index={v?.index}
      measureRef={v?.measureRef}
    />
  );
}

// Delegated HTML5 drag-and-drop over the note list. Every row carries data-dir
// (note rows also data-id), so ONE handler set on the nav resolves any drop
// target. Two gestures: dropping on a FOLDER (its header or
// the root zone / empty space for the notebook root) MOVES the note there;
// dropping on another NOTE GROUPS the two — a new folder beside the target
// note, both notes moved in. Neither runs on the drop itself: the hook only
// reports what was asked (`NoteDrop`) and App confirms — a modal with Enter as
// the go-ahead for a move, a name prompt for a group — because a slip while
// clicking a row must never silently relocate a file. Zero React state and
// zero extra DOM — the affordances are classes toggled imperatively (the root
// zone is a CSS pseudo-element), which protects both the row memoization and
// scrollRowIntoView's child-index mapping.
const DRAG_TYPE = "application/x-noteside-note";

/** What a completed sidebar drag asks for (App confirms before acting). */
export type NoteDrop =
  | { kind: "move"; id: string; dir: string }
  | { kind: "group"; id: string; targetId: string };

type ListDnd = Pick<
  React.DOMAttributes<HTMLElement>,
  "onDragStart" | "onDragOver" | "onDrop" | "onDragLeave" | "onDragEnd"
>;

/** The dragged note while a drag from OUR list is in flight. */
interface DragSource {
  id: string;
  dir: string;
}

/** A resolved drop target, or null for "nothing to do" (no-drop cursor). */
type DropHit =
  | { kind: "move"; dir: string; el: Element | null }
  | { kind: "group"; targetId: string; el: Element };

function resolveDrop(nav: Element, target: Element, from: DragSource): DropHit | null {
  // A note row groups; the row's own kebab/pin buttons resolve to their row.
  const row = target.closest?.(".av-item");
  if (row) {
    const targetId = row.getAttribute("data-id") ?? "";
    return targetId && targetId !== from.id ? { kind: "group", targetId, el: row } : null;
  }
  // A folder header moves into that folder; anything else = root.
  const dir = target.closest?.("[data-dir]")?.getAttribute("data-dir") ?? "";
  if (dir === from.dir) return null; // its own folder (or the root, for a root note)
  // Ring the group's header; a root target rings the root zone instead (nav class).
  const el = dir ? nav.querySelector(`.av-grouphead[data-dir="${CSS.escape(dir)}"]`) : null;
  return { kind: "move", dir, el };
}

function useListDnd(onDrop: (drop: NoteDrop) => void): ListDnd {
  const marked = useRef<Element | null>(null);
  const from = useRef<DragSource | null>(null);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  }, [onDrop]);
  return useMemo<ListDnd>(() => {
    // Hide the rings/zones. Does NOT forget the drag source: dragleave fires
    // when the pointer swings out over the editor mid-gesture, and the next
    // dragover back inside must still know what is being dragged — otherwise
    // it can't preventDefault(), no target rings, and drop never fires.
    const hideAffordances = (nav: Element | null) => {
      marked.current?.classList.remove("is-drop");
      marked.current = null;
      nav?.classList.remove("is-dragging", "is-drag-nested", "is-drop-root");
    };
    // The gesture ended (drop, or dragend after Esc/cancel): forget everything.
    const end = (nav: Element | null) => {
      hideAffordances(nav);
      from.current = null;
    };
    return {
      // dragstart bubbles from the row (which already set the payload).
      onDragStart(e) {
        const row = (e.target as Element).closest?.(".av-item");
        if (!row) return;
        const dir = row.getAttribute("data-dir") ?? "";
        from.current = { id: row.getAttribute("data-id") ?? "", dir };
        e.currentTarget.classList.add("is-dragging");
        // A note leaving a folder needs somewhere to land at the root even when
        // no root note is on screen — reveal the root drop zone (::after).
        if (dir) e.currentTarget.classList.add("is-drag-nested");
      },
      onDragOver(e) {
        if (!e.dataTransfer.types.includes(DRAG_TYPE) || !from.current) return;
        e.preventDefault();
        const nav = e.currentTarget;
        nav.classList.add("is-dragging");
        // Re-entering after a dragleave: the root drop zone for a nested note
        // was hidden with the other affordances — show it again.
        nav.classList.toggle("is-drag-nested", from.current.dir !== "");
        const hit = resolveDrop(nav, e.target as Element, from.current);
        // "none" shows the no-drop cursor and suppresses the drop event.
        e.dataTransfer.dropEffect = hit ? "move" : "none";
        const el = hit?.el ?? null;
        if (el !== marked.current) {
          marked.current?.classList.remove("is-drop");
          el?.classList.add("is-drop");
          marked.current = el;
        }
        nav.classList.toggle("is-drop-root", hit?.kind === "move" && hit.dir === "");
      },
      onDrop(e) {
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (!id) return;
        e.preventDefault();
        const nav = e.currentTarget;
        // Resolve against the payload, not the dragstart ref — the ref is what
        // dragover used, but the payload is authoritative for the id.
        const hit = resolveDrop(nav, e.target as Element, { id, dir: noteDir(id) });
        end(nav);
        if (!hit) return; // dropped back where it came from / onto itself
        onDropRef.current(
          hit.kind === "group"
            ? { kind: "group", id, targetId: hit.targetId }
            : { kind: "move", id, dir: hit.dir },
        );
      },
      onDragLeave(e) {
        // Only when actually leaving the nav, not when moving between children.
        // WebKit reports relatedTarget as null on drag events, so fall back to
        // the pointer position against the nav's box (a row-to-row transition
        // would otherwise blink the affordances off and on every frame).
        const nav = e.currentTarget;
        const related = e.relatedTarget as Node | null;
        if (related) {
          if (nav.contains(related)) return;
        } else {
          const r = nav.getBoundingClientRect();
          const inside =
            e.clientX >= r.left &&
            e.clientX < r.right &&
            e.clientY >= r.top &&
            e.clientY < r.bottom;
          if (inside) return;
        }
        hideAffordances(nav);
      },
      // dragend bubbles from the dragged row — covers an Esc-cancelled drag.
      onDragEnd(e) {
        end(e.currentTarget);
      },
    };
  }, []);
}

// Both lists keep the active row on screen when the OPEN note changes: Mod-j /
// Mod-k step through notes without touching the scroll position, so without
// this the selection walks off the fold. The effects key on the note's
// IDENTITY (`shownFor`), never its row index — collapsing or expanding a group
// above the active note shifts every index below it (so does an autosave,
// which floats the note to the top of its group), and an index-keyed effect
// re-scrolled the active row into view on every folder toggle: the list
// "jumped down" each click (user-flagged 2026-09-05). A note opened inside a
// collapsed group has no row until App expands the group, so the scroll waits
// for the row (the id stays unmarked while the index is -1) and fires once.
// Written twice rather than as a hook taking the scroller: the virtualizer
// may not flow into a hook argument (react/incompatible-library).
const activeRowIndex = (rows: SidebarRow[], activeId: string | null) =>
  activeId ? rows.findIndex((r) => r.kind === "note" && r.note.id === activeId) : -1;
const needsScroll = (activeId: string | null, activeIndex: number, shownFor: string | null) =>
  activeIndex >= 0 && !!activeId && activeId !== shownFor;

// ── keyboard navigation of the sidebar ──────────────────────────────────────
// The list is ONE focus stop with role="tree". The keyboard cursor lives in a
// ref (by row KEY, so a collapse or an autosave reorder can't move it to the
// wrong row) and is drawn by two imperative writes per move: a `data-cursor`
// attribute on the row and `aria-activedescendant` on the list. No row holds
// React state for it, so a cursor move re-renders nothing, and a virtualized
// row that isn't mounted never has to hold focus. The layout effect repaints
// after every list render because virtual rows remount as they scroll in.
// An attribute, not a class: React rewrites className when `is-active` flips.
//
// `data-hold-focus` on the list tells the editor's mount focus to yield (see
// editor.tsx): Space opens a note without leaving the list, and the remount
// must not take focus. A pointer press, Enter, Esc and blur clear it.

/** What the tree does beyond the row handlers. Stable identities from App. */
interface TreeActions {
  /** Bumped by the focusSidebar command (and after a dialog the tree opened). */
  focusToken: number;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string, title: string) => void;
  onFolderRename: (dir: string) => void;
  onFolderDelete: (dir: string) => void;
  /** Esc: hand focus back to the editor. */
  onLeave: () => void;
}

const TYPEAHEAD_MS = 700;
const HOLD_FOCUS = "data-hold-focus";

function useSidebarTree(
  rows: SidebarRow[],
  handlers: RowHandlers,
  tree: TreeActions,
  listRef: React.RefObject<HTMLElement | null>,
  revealRef: React.RefObject<((index: number) => void) | null>,
) {
  const cursor = useRef<string | null>(null);
  const lastIndex = useRef(0);
  const typed = useRef({ text: "", at: 0 });
  const latest = useRef({ rows, handlers, tree });
  useLayoutEffect(() => {
    latest.current = { rows, handlers, tree };
  });

  // Resolve the cursor against the current rows (recovering a vanished row),
  // then mark its element and point aria-activedescendant at it.
  const paint = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const all = latest.current.rows;
    let at = rowIndexOf(all, cursor.current);
    if (at < 0 && cursor.current !== null)
      at = recoverCursor(all, cursor.current, lastIndex.current);
    if (at >= 0) {
      cursor.current = sidebarRowKey(all[at]);
      lastIndex.current = at;
    }
    const id = at >= 0 ? sidebarRowDomId(cursor.current ?? "") : "";
    const el = id ? document.getElementById(id) : null;
    const prev = list.querySelector("[data-cursor]");
    if (prev && prev !== el) prev.removeAttribute("data-cursor");
    if (el && list.contains(el)) {
      el.setAttribute("data-cursor", "");
      list.setAttribute("aria-activedescendant", id);
    } else {
      list.removeAttribute("aria-activedescendant");
    }
  }, [listRef]);
  useLayoutEffect(() => paint());

  const move = useCallback(
    (index: number) => {
      const all = latest.current.rows;
      if (index < 0 || index >= all.length) return;
      cursor.current = sidebarRowKey(all[index]);
      lastIndex.current = index;
      revealRef.current?.(index);
      paint();
    },
    [paint, revealRef],
  );

  // The cursor follows the open note (a click, Mod-j/k, the finder), so the
  // next arrow key starts from what the user is looking at.
  const activeId = handlers.activeId;
  const activeShown = rowIndexOf(rows, activeId) >= 0;
  useEffect(() => {
    if (!activeId || !activeShown) return;
    cursor.current = activeId;
    paint();
  }, [activeId, activeShown, paint]);

  // The cursor's row index, falling back to the open note's row (first focus)
  // or the nearest row (its row vanished). -1 for an empty list.
  const ensureCursor = useCallback((): number => {
    const { rows: all, handlers: h } = latest.current;
    const at = rowIndexOf(all, cursor.current);
    if (at >= 0) return at;
    return cursor.current === null
      ? initialCursor(all, h.activeId)
      : recoverCursor(all, cursor.current, lastIndex.current);
  }, []);

  // The focusSidebar command: focus the list and bring the cursor into view.
  // Only a token bump AFTER mount counts: the list remounts when the notebook
  // crosses the virtualization threshold, and that must not pull focus.
  const seenToken = useRef(tree.focusToken);
  useEffect(() => {
    const list = listRef.current;
    if (tree.focusToken === seenToken.current || !list) return;
    seenToken.current = tree.focusToken;
    list.classList.add("is-kbd");
    list.setAttribute(HOLD_FOCUS, "");
    list.focus({ preventScroll: true });
    move(ensureCursor());
  }, [tree.focusToken, listRef, move, ensureCursor]);

  return useMemo(() => {
    return {
      role: "tree" as const,
      tabIndex: 0,
      "aria-label": "Notes",
      onFocus(e: React.FocusEvent<HTMLElement>) {
        if (e.target !== e.currentTarget) return;
        const at = ensureCursor();
        if (at >= 0) {
          cursor.current = sidebarRowKey(latest.current.rows[at]);
          lastIndex.current = at;
        }
        paint();
      },
      onBlur(e: React.FocusEvent<HTMLElement>) {
        if (e.target !== e.currentTarget) return;
        e.currentTarget.classList.remove("is-kbd");
        e.currentTarget.removeAttribute(HOLD_FOCUS);
      },
      // A pointer press puts the cursor on the pressed row and hands the
      // remount focus back to the editor (a clicked note opens to type in).
      onMouseDown(e: React.MouseEvent<HTMLElement>) {
        const list = e.currentTarget;
        list.classList.remove("is-kbd");
        list.removeAttribute(HOLD_FOCUS);
        const row = (e.target as Element).closest?.('[role="treeitem"]');
        if (row && row.id.startsWith("sbr-")) {
          cursor.current = decodeURIComponent(row.id.slice(4));
          paint();
        }
      },
      // The ContextMenu key fires a native contextmenu at the focused list;
      // rows stop their own, this swallows the list's.
      onContextMenu(e: React.MouseEvent<HTMLElement>) {
        if (e.target === e.currentTarget) e.preventDefault();
      },
      onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
        if (e.target !== e.currentTarget || e.nativeEvent.isComposing) return;
        const list = e.currentTarget;
        const { rows: all, handlers: h, tree: t } = latest.current;
        const at = ensureCursor();
        list.classList.add("is-kbd");
        const row = at >= 0 ? all[at] : undefined;
        if (isMenuKey(e)) {
          if (!row || row.kind === "divider") return;
          e.preventDefault();
          openedFromKeyboard();
          const el = document.getElementById(sidebarRowDomId(sidebarRowKey(row)));
          const r = (el ?? list).getBoundingClientRect();
          if (row.kind === "note") {
            h.onContext(row.note.id, row.note.title, row.note.pinned, r.left + 16, r.bottom);
          } else h.onFolderContext(row.dir, r.left + 16, r.bottom);
          return;
        }
        // Type-ahead: printable keys jump to the next row whose label starts
        // with what was typed in the last 700ms. One repeated letter cycles
        // through the rows starting with it.
        if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          const now = performance.now();
          const buf = typed.current;
          buf.text = now - buf.at < TYPEAHEAD_MS ? buf.text + e.key : e.key;
          buf.at = now;
          const q = /^(.)\1+$/u.test(buf.text) ? buf.text[0] : buf.text;
          const hit = typeAheadMatch(all, at, q);
          if (hit >= 0) move(hit);
          return;
        }
        // Backspace corrects the type-ahead instead of deleting a note (only
        // Delete and Mod-Backspace delete; see treeKey).
        if (e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          const buf = typed.current;
          if (performance.now() - buf.at < TYPEAHEAD_MS) {
            buf.text = buf.text.slice(0, -1);
            buf.at = performance.now();
          }
          return;
        }
        const page = Math.max(1, Math.floor(list.clientHeight / 52) - 1);
        const intent = treeKey(all, at, e, page);
        if (!intent) return;
        e.preventDefault();
        switch (intent.kind) {
          case "cursor":
            move(intent.index);
            return;
          case "toggle":
            if (at >= 0) move(at);
            h.onToggleFolder(intent.dir);
            return;
          case "open":
            if (intent.stay) {
              if (intent.id === h.activeId) return;
              list.setAttribute(HOLD_FOCUS, "");
            } else list.removeAttribute(HOLD_FOCUS);
            h.onPick(intent.id);
            return;
          case "rename":
            if (intent.row.kind === "note") t.onRename(intent.row.note.id, intent.row.note.title);
            else if (intent.row.kind === "folder") t.onFolderRename(intent.row.dir);
            return;
          case "delete":
            if (intent.row.kind === "note") t.onDelete(intent.row.note.id, intent.row.note.title);
            else if (intent.row.kind === "folder") t.onFolderDelete(intent.row.dir);
            return;
          case "leave":
            list.removeAttribute(HOLD_FOCUS);
            list.blur();
            t.onLeave();
            return;
        }
      },
    };
  }, [move, paint, ensureCursor]);
}

// The plain list for typical notebooks. Rows render as DIRECT children of the
// list in row-model order — the invariant scrollRowIntoView's
// container.children[index] mapping depends on.
function PlainNoteList({
  rows,
  handlers,
  tree,
  dnd,
}: {
  rows: SidebarRow[];
  handlers: RowHandlers;
  tree: TreeActions;
  dnd: ListDnd;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const shownFor = useRef<string | null>(null);
  const activeId = handlers.activeId;
  const activeIndex = activeRowIndex(rows, activeId);
  useEffect(() => {
    if (!needsScroll(activeId, activeIndex, shownFor.current)) return;
    shownFor.current = activeId;
    scrollRowIntoView(listRef.current, activeIndex);
  }, [activeId, activeIndex]);
  const revealRef = useRef<((index: number) => void) | null>(null);
  useEffect(() => {
    revealRef.current = (index) => scrollRowIntoView(listRef.current, index);
  }, []);
  const treeProps = useSidebarTree(rows, handlers, tree, listRef, revealRef);

  return (
    <div className="av-list" ref={listRef} {...treeProps} {...dnd}>
      {rows.map((r) => renderRow(r, handlers))}
    </div>
  );
}

// Windowed note list for large notebooks — measures real row heights (titles
// may wrap), so the scrollbar stays accurate without assuming a fixed row size.
function VirtualNoteList({
  rows,
  handlers,
  tree,
  dnd,
}: {
  rows: SidebarRow[];
  handlers: RowHandlers;
  tree: TreeActions;
  dnd: ListDnd;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // The virtualizer returns unmemoizable functions. That is expected here: its
  // result stays in this list and never flows into a memoized child or hook.
  // oxlint-disable-next-line react/incompatible-library
  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => {
      const k = rows[i].kind;
      return k === "note" ? 54 : k === "divider" ? 15 : 30;
    },
    // Measurements cache by key, so a collapse (which shifts indices) doesn't
    // re-measure every surviving row against the wrong cached height.
    getItemKey: (i) => rowKey(rows[i]),
    overscan: 10,
  });
  const shownFor = useRef<string | null>(null);
  const activeId = handlers.activeId;
  const activeIndex = activeRowIndex(rows, activeId);
  useEffect(() => {
    if (!needsScroll(activeId, activeIndex, shownFor.current)) return;
    shownFor.current = activeId;
    virt.scrollToIndex(activeIndex, { align: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, activeIndex]);
  // The tree's reveal goes through the virtualizer: an off-screen cursor row
  // isn't mounted until scrollToIndex brings it in, and the tree's layout
  // effect then marks it on the render that mounts it.
  const revealRef = useRef<((index: number) => void) | null>(null);
  useEffect(() => {
    revealRef.current = (index) => virt.scrollToIndex(index, { align: "auto" });
  });
  const treeProps = useSidebarTree(rows, handlers, tree, scrollRef, revealRef);

  return (
    <div className="av-list" ref={scrollRef} {...treeProps} {...dnd}>
      {/* flexShrink 0: .av-list is a column flexbox and these rows are
          absolutely positioned (zero content height), so a shrinkable sizer
          collapsed to the viewport — the scroll extent then ended at the last
          RENDERED row, and every far scrollToIndex chased it ~600px a frame
          for a second or more. */}
      <div
        style={{ height: virt.getTotalSize(), position: "relative", width: "100%", flexShrink: 0 }}
      >
        {virt.getVirtualItems().map((item) =>
          renderRow(rows[item.index], handlers, {
            index: item.index,
            top: item.start,
            measureRef: virt.measureElement,
          }),
        )}
      </div>
    </div>
  );
}

const Sidebar = memo(function Sidebar({
  open,
  rows,
  activeId,
  tree,
  onPick,
  onContext,
  onTogglePin,
  onRename,
  onToggleFolder,
  onFolderContext,
  onDropNote,
  onNew,
  onNewFolder,
  onSettings,
  chords,
  notebookName,
  onSwitchNotebook,
  updateAvailable,
  width,
  onResizeEnd,
}: {
  open: boolean;
  rows: SidebarRow[];
  activeId: string | null;
  /** Keyboard-tree actions + the focus token (a memoized object from App). */
  tree: TreeActions;
  /** The user's chord overrides, for the tooltips (a stable reference). */
  chords?: ChordOverrides;
  /** The open notebook's folder name (null before one loads) — the brand's subline. */
  notebookName: string | null;
  onSwitchNotebook: () => void;
  onPick: (id: string) => void;
  onContext: (id: string, title: string, pinned: boolean, x: number, y: number) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onRename: (id: string, title: string) => void;
  onToggleFolder: (dir: string) => void;
  onFolderContext: (dir: string, x: number, y: number) => void;
  /** A completed row drag (move onto a folder / group onto a note); App confirms. */
  onDropNote: (drop: NoteDrop) => void;
  onNew: () => void;
  onNewFolder: () => void;
  onSettings: () => void;
  /** Show the "update available" dot on the Settings button. */
  updateAvailable: boolean;
  /** Committed width (cfg.sidebarWidth). Live drag writes --sidebar-w directly. */
  width: number;
  onResizeEnd: (width: number) => void;
}) {
  // Minute tick so memoized rows still refresh their "5m ago" labels (they used
  // to piggyback on unrelated App re-renders).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const dnd = useListDnd(onDropNote);
  const handlers: RowHandlers = {
    activeId,
    onPick,
    onContext,
    onTogglePin,
    onRename,
    onToggleFolder,
    onFolderContext,
    now,
  };
  // Drag-to-resize. The live drag writes the --sidebar-w var imperatively (no
  // React re-render per pointer move — the perf rule for pointer affordances);
  // React state only commits once, on pointer-up, through onResizeEnd.
  const [resizing, setResizing] = useState(false);
  const onHandleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    // Pointer capture keeps move/up flowing to the handle even outside the
    // window, and pointercancel (OS gestures, Cmd-Tab) MUST end the drag —
    // orphaned window listeners would leave the sidebar glued to a buttonless
    // pointer until the next click.
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = width;
    setResizing(true);
    // steady col-resize cursor while dragging, even when the pointer outruns
    // the 5px handle
    document.documentElement.style.cursor = "col-resize";
    const move = (ev: PointerEvent) => {
      const w = clampSidebarWidth(startW + ev.clientX - startX);
      document.documentElement.style.setProperty("--sidebar-w", w + "px");
    };
    const finish = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", finish);
      document.documentElement.style.cursor = "";
      setResizing(false);
      onResizeEnd(clampSidebarWidth(startW + ev.clientX - startX));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
  };
  return (
    <aside
      className={"av-sidebar" + (open ? "" : " is-collapsed") + (resizing ? " is-resizing" : "")}
    >
      <div className="av-sidebar-inner">
        <div className="av-brand">
          <div className="av-brandmark">
            <span className="av-brandtile">
              <BrandMark size={22} className="av-brandlogo" />
            </span>
            Noteside
          </div>
          {/* The subline names the OPEN notebook (a multi-notebook user should
              never wonder which one they're in) and opens the switcher — the
              pointer twin of Mod-o / :notebook beside the titlebar button. */}
          {notebookName ? (
            <button
              type="button"
              className="av-brandsub av-notebook"
              title={tip("switch notebook", "notebooks", chords)}
              onClick={onSwitchNotebook}
            >
              <IconFolderOpen size={11} aria-hidden="true" />
              <span className="av-notebook-name">{notebookName}</span>
              <IconChevronDown size={11} aria-hidden="true" />
            </button>
          ) : (
            <div className="av-brandsub">fast, minimalist notes</div>
          )}
        </div>
        {rows.length <= VIRTUAL_THRESHOLD ? (
          <PlainNoteList rows={rows} handlers={handlers} tree={tree} dnd={dnd} />
        ) : (
          <VirtualNoteList rows={rows} handlers={handlers} tree={tree} dnd={dnd} />
        )}
        <div className="av-sidefoot">
          {/* New folder rides beside New note — the one always-visible pointer
              path to a FIRST folder (every other one hangs off an existing
              folder header or a note's menu). */}
          <div className="av-sidefoot-row">
            <button
              className="av-config is-primary"
              title={tip("New note", "new", chords)}
              onClick={onNew}
            >
              <IconPlus className="av-cfg-glyph" size={15} aria-hidden="true" />
              New note
            </button>
            <button
              className="av-config av-config-icon"
              title="New folder"
              aria-label="New folder"
              onClick={onNewFolder}
            >
              <IconFolderPlus className="av-cfg-glyph" size={15} aria-hidden="true" />
            </button>
          </div>
          <button
            className="av-config"
            title={tip("Settings", "settings", chords)}
            onClick={onSettings}
          >
            <IconAdjustmentsHorizontal className="av-cfg-glyph" size={15} aria-hidden="true" />
            Settings
            {updateAvailable && (
              <span
                className="av-update-dot"
                title="Update available"
                aria-label="Update available"
              />
            )}
          </button>
        </div>
      </div>
      <div
        className="av-sidebar-resize"
        title="drag to resize — double-click to reset"
        onPointerDown={onHandleDown}
        onDoubleClick={() => onResizeEnd(CONFIG_DEFAULTS.sidebarWidth)}
      />
    </aside>
  );
});

function NotebookPicker({ onPick, onSwitcher }: { onPick: () => void; onSwitcher: () => void }) {
  return (
    <div className="av-empty">
      <div className="av-mark" role="img" aria-label="Noteside">
        <BrandMark size={48} cursorClassName="cur" />
      </div>
      <div className="av-empty-title">Open a notebook</div>
      <div className="av-empty-sub">
        A notebook is a folder of Markdown files. Your notes stay as plain files on your disk.
      </div>
      <div className="av-empty-actions">
        <button type="button" className="set-done" onClick={onPick}>
          Open folder…
        </button>
        {/* the switcher holds the recent notebooks and the "New notebook…" form */}
        <button type="button" className="av-emptybtn" onClick={onSwitcher}>
          New or recent notebook…
        </button>
      </div>
    </div>
  );
}

function EmptyState({
  onReopen,
  hasClosed,
  notebookEmpty,
  onNew,
  onFind,
  onCommands,
  chords,
}: {
  onReopen: () => void;
  hasClosed: boolean;
  /** The notebook holds no notes: there is nothing to pick or reopen. */
  notebookEmpty: boolean;
  onNew: () => void;
  onFind: () => void;
  onCommands: () => void;
  chords?: ChordOverrides;
}) {
  // Each hint follows a rebind and drops out when its command is unbound.
  const hints = (
    [
      ["find", "find a note"],
      ["new", "new note"],
      ["cheatsheet", "all shortcuts"],
    ] as const
  )
    .filter(([id]) => !(notebookEmpty && id === "find"))
    .map(([id, label]) => ({ keys: shortcutFor(id, chords), label }))
    .filter((h) => h.keys);
  return (
    <div className="av-empty">
      <div className="av-mark" role="img" aria-label="Noteside">
        <BrandMark size={48} cursorClassName="cur" />
      </div>
      {notebookEmpty ? (
        <>
          <div className="av-empty-title">This notebook is empty</div>
          <div className="av-empty-sub">
            Each note you create is saved as a Markdown file in this folder.
          </div>
        </>
      ) : (
        <>
          <div className="av-empty-title">No note open</div>
          <div className="av-empty-sub">
            {hasClosed ? "You closed the note." : "Pick a note to begin."} Choose one from the
            sidebar
            {hasClosed && (
              <>
                , or{" "}
                <button className="av-link" onClick={onReopen}>
                  reopen the last one
                </button>
              </>
            )}
            .
          </div>
        </>
      )}
      <div className="av-empty-actions">
        <button type="button" className="set-done" onClick={onNew}>
          New note
        </button>
        {!notebookEmpty && (
          <button type="button" className="av-emptybtn" onClick={onFind}>
            Find a note
          </button>
        )}
        <button type="button" className="av-emptybtn" onClick={onCommands}>
          All commands
        </button>
      </div>
      {hints.length > 0 && (
        <div className="av-empty-keys">
          {hints.map((h, i) => (
            <span key={h.label}>
              {i > 0 && " · "}
              <kbd>{h.keys}</kbd> {h.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function App() {
  const [cfg, setCfg] = useState<Config>(bootConfig);
  const [status, setStatus] = useState<Status>("boot");
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  // Fresh mirror of `notes` for async handlers: an awaited IPC can outlive the
  // closed-over array (an autosave's onNoteSaved patches a row mid-flight), so
  // post-await reads go through the ref, never the stale closure.
  const notesRef = useRef(notes);
  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);
  // The notebook's folders (sorted rel dirs, empties included — first-class
  // data from the backend scan). Mutating ops patch it locally; the watcher's
  // refresh is the eventual-consistency backstop, identity-guarded so an
  // unchanged list never re-renders the memoized sidebar.
  const [folders, setFolders] = useState<string[]>([]);
  const refreshFolders = useCallback(async (isStale: () => boolean = () => false) => {
    try {
      const dirs = await backend.listFolders();
      if (isStale()) return; // a notebook switch landed while listFolders was in flight
      setFolders((prev) =>
        prev.length === dirs.length && prev.every((d, i) => d === dirs[i]) ? prev : dirs,
      );
    } catch {
      /* the folder list self-heals from note paths (allDirs) */
    }
  }, []);
  const [navOpen, setNavOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // "theme" picks the theme; a slot picks the theme `system` uses for that OS mode.
  const [themePickerOpen, setThemePickerOpen] = useState<"theme" | ThemeSlot | false>(false);
  const [notebookSwitcherOpen, setNotebookSwitcherOpen] = useState(false);
  // The open notebook's path — drives the switcher's "current" marker + no-op guard.
  const [notebookPath, setNotebookPath] = useState<string | null>(null);
  const notebookPathRef = useRef(notebookPath);
  useEffect(() => {
    notebookPathRef.current = notebookPath;
  }, [notebookPath]);
  // Collapsed folder groups — client MACHINE state in localStorage (the
  // boot-theme / update-cache precedent, never the config file), per notebook.
  // The ref mirror keeps the mutating helpers stable for the memoized rows.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const collapsedRef = useRef(collapsed);
  const setAndPersistCollapsed = useCallback((mutate: (next: Set<string>) => void) => {
    const next = new Set(collapsedRef.current);
    mutate(next);
    collapsedRef.current = next;
    setCollapsed(next);
    const nb = notebookPathRef.current;
    if (!nb) return;
    try {
      localStorage.setItem(`noteside:folders-collapsed:${nb}`, JSON.stringify([...next]));
    } catch {
      /* private mode / quota — collapse just won't persist */
    }
  }, []);
  const toggleFolder = useCallback(
    (dir: string) => {
      setAndPersistCollapsed((next) => {
        if (!next.delete(dir)) next.add(dir);
      });
    },
    [setAndPersistCollapsed],
  );
  const expandFolder = useCallback(
    (dir: string) => {
      if (!collapsedRef.current.has(dir)) return;
      setAndPersistCollapsed((next) => {
        next.delete(dir);
      });
    },
    [setAndPersistCollapsed],
  );
  // Whole-sidebar folds (:foldall / :unfoldall, the folder menu). Stable
  // identities (the memoized header rows receive the menu opener), reading
  // the folder list through a latest-ref written below once `dirs` exists.
  const dirsRef = useRef<string[]>([]);
  const collapseAll = useCallback(() => {
    setAndPersistCollapsed((next) => {
      for (const d of dirsRef.current) next.add(d);
    });
  }, [setAndPersistCollapsed]);
  const expandAll = useCallback(() => {
    setAndPersistCollapsed((next) => next.clear());
  }, [setAndPersistCollapsed]);
  // Restore this notebook's collapse set when it opens/switches.
  useEffect(() => {
    let stored: unknown = [];
    if (notebookPath) {
      try {
        const raw = localStorage.getItem(`noteside:folders-collapsed:${notebookPath}`);
        if (raw) stored = JSON.parse(raw);
      } catch {
        /* corrupt / unavailable — start fully expanded */
      }
    }
    const next = new Set(
      Array.isArray(stored) ? stored.filter((d): d is string => typeof d === "string") : [],
    );
    collapsedRef.current = next;
    // Syncs from localStorage, an external store, when the notebook changes.
    // oxlint-disable-next-line react/set-state-in-effect
    setCollapsed(next);
  }, [notebookPath]);
  const [finder, setFinder] = useState<{ mode: FinderMode } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [cmdSearchOpen, setCmdSearchOpen] = useState(false);
  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);
  const [refocus, setRefocus] = useState(0);
  // Bumped to move focus into the sidebar's note list (see useSidebarTree).
  const [sidebarFocus, setSidebarFocus] = useState(0);
  // Set when the next `refocus` should land on the sidebar instead of the editor.
  const sidebarReturn = useRef(false);
  // Whether the pending delete was asked for from the sidebar list. If the
  // trash then refuses it, the "delete permanently?" dialog returns there too.
  // (Checking focus at failure time races the list's own refocus.)
  const deleteFromList = useRef(false);
  // The open editor's command dispatch (registered via onRegisterDispatch) —
  // lets the searchable palette run editor-action commands (table ops).
  const editorDispatchRef = useRef<((cmd: Command) => void) | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: NotifyKind } | null>(null);
  const toastTimer = useRef<number | null>(null);
  // Update-check state lives here (not in SettingsPanel) so the boot check can run
  // with Settings closed and drive the Settings-button badge; the panel reads it.
  const version = useAppVersion();
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  // On-demand re-check (the Settings About row's button); shares the App state so
  // a manual check clears/sets the badge too.
  const runUpdateCheck = useCallback(async (): Promise<UpdateCheck> => {
    const r = await checkForUpdate(version);
    setUpdate(r);
    // Only a completed check arms the 24h throttle — a failed/offline probe must
    // not cache as "checked", or it would suppress the next launch's check and
    // hide a genuinely available update for up to a day.
    if (r.kind !== "error")
      writeUpdateCache({ ts: Date.now(), latest: r.kind === "available" ? r.latest : version });
    return r;
  }, [version]);
  // Note pending deletion (the confirm modal is open); null when closed. Every
  // delete path — the native context menu, :rm, the palette/chord — routes here
  // so a destructive action always confirms, and the modal is reachable (and
  // testable) without the native menu.
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  // Note being renamed (the rename input modal is open); null when closed.
  const [pendingRename, setPendingRename] = useState<{ id: string; title: string } | null>(null);
  // Note being moved (the move-to-folder picker is open); null when closed.
  const [pendingMove, setPendingMove] = useState<{ id: string; title: string } | null>(null);
  // Folder-name prompt (New folder / New subfolder); `parent` "" = the root.
  const [pendingNewFolder, setPendingNewFolder] = useState<{ parent: string } | null>(null);
  // Folder being renamed (last segment) / recursively deleted (with the walk of
  // everything remove_dir_all would take, not just the indexed notes).
  const [pendingFolderRename, setPendingFolderRename] = useState<{ dir: string } | null>(null);
  const [pendingFolderDelete, setPendingFolderDelete] = useState<{
    dir: string;
    contents: FolderContents;
  } | null>(null);
  // The trash refused a delete (no trash on that volume) and nothing was
  // removed: this second confirm offers the permanent delete. Never automatic.
  const [pendingPermanent, setPendingPermanent] = useState<
    { kind: "note"; id: string; title: string } | { kind: "folder"; dir: string } | null
  >(null);
  // Open in-app folder context menu (web/demo only — Tauri pops the native one).
  const [folderMenu, setFolderMenu] = useState<{ dir: string; x: number; y: number } | null>(null);
  // Open in-app note context menu (web/demo only — Tauri pops the native one).
  const [noteMenu, setNoteMenu] = useState<{
    id: string;
    title: string;
    pinned: boolean;
    x: number;
    y: number;
  } | null>(null);
  // first-launch vim / plain-keyboard choice; cleared (and persisted) once picked
  const [onboarding, setOnboarding] = useState(false);

  const configLoaded = useRef(false);

  // Errors linger longer than confirmations — they usually carry a reason worth
  // reading, and unlike "note saved" they aren't predictable from what you just did.
  const flash = useCallback((msg: string, kind: NotifyKind = "info") => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast({ msg, kind });
    toastTimer.current = window.setTimeout(
      () => {
        toastTimer.current = null;
        setToast(null);
      },
      kind === "error" ? 3600 : 1600,
    );
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  // The editing session owns the whole per-buffer loop: working/saved/dirty,
  // autosave, open/save/quit, the config buffer kind, external reconcile, and the
  // editor remount key. App keeps the sidebar list, config *semantics*, and chrome.
  const { session, snapshot: s } = useEditingSession({
    backend,
    autosaveMs: AUTOSAVE_MS,
    notify: flash,
    onConfigApply: (text) => {
      const next = parseConfig(text, cfg);
      setCfg(next);
      // A partial apply must not report as a clean one. Unrecognized directives
      // are kept in the buffer verbatim, but they did nothing — say so, and name
      // them, or the user is left believing a setting took effect (issue #24).
      const ignored = unrecognizedDirectives(next);
      if (!ignored.length) {
        // vim :map lines still parse + round-trip, but the vim subset doesn't
        // apply them — be honest rather than silently inert.
        if (next.keymaps.length > 0) {
          flash("config applied — vim :map lines aren't applied by this editor", "error");
          return;
        }
        flash("config applied");
        return;
      }
      const keys = ignored.map((l) => l.trim().split(/[\s=]+/)[1] ?? l.trim()).slice(0, 3);
      const more = ignored.length > keys.length ? `, +${ignored.length - keys.length} more` : "";
      flash(`config applied — not recognized: ${keys.join(", ")}${more}`, "error");
    },
    onNoteSaved: (meta) => setNotes((ns) => ns.map((n) => (n.id === meta.id ? meta : n))),
    onNoteRenamed: (oldId, meta) => setNotes((ns) => ns.map((n) => (n.id === oldId ? meta : n))),
    onNotesChanged: (list) => setNotes((prev) => (sameMetaList(prev, list) ? prev : list)),
  });

  // The sidebar's row model — ONE derivation shared by the lists and the
  // Mod-j/k stepper, so what you see is exactly what you step through.
  const rows = useMemo(
    () => buildSidebarRows(notes, folders, collapsed),
    [notes, folders, collapsed],
  );
  const dirs = useMemo(() => allDirs(notes, folders), [notes, folders]);
  useEffect(() => {
    dirsRef.current = dirs;
  }, [dirs]);

  // Remember the open note per notebook (see readLastNote). Keyed on the id,
  // so a rename or move that migrates the buffer updates it too. A notebook
  // switch closes the buffer before the path changes, so an old note is never
  // filed under the new notebook.
  useEffect(() => {
    if (s.status !== "note" || !s.activeId || !notebookPath) return;
    try {
      localStorage.setItem(lastNoteKey(notebookPath), s.activeId);
    } catch {
      /* private mode / quota — the notebook just opens on its first note */
    }
  }, [s.status, s.activeId, notebookPath]);

  // Opening a note inside a collapsed group expands it — the active note must
  // always be visible (it also keeps Mod-j/k's visual-order stepping defined).
  useEffect(() => {
    if (s.status !== "note" || !s.activeId) return;
    const dir = noteDir(s.activeId);
    if (dir) expandFolder(dir);
  }, [s.status, s.activeId, expandFolder]);

  // Apply the theme: data-theme + inline palette vars + the boot-theme mirror.
  // Keyed on the theme fields ONLY, so font/scale key-repeat doesn't recompute
  // the palette or re-write localStorage (see the debounced persist below). The
  // OS setting counts only under `theme = system`, so a fixed theme ignores it.
  const osDark = usePrefersDark();
  const followDark = cfg.theme === SYSTEM_THEME && osDark;
  const themeChoice = useMemo(
    () => ({ theme: cfg.theme, lightTheme: cfg.lightTheme, darkTheme: cfg.darkTheme }),
    [cfg.theme, cfg.lightTheme, cfg.darkTheme],
  );
  useEffect(() => {
    const r = document.documentElement;
    const theme = effectiveTheme(themeChoice, followDark);
    if (r.getAttribute("data-theme") !== theme.mode) r.setAttribute("data-theme", theme.mode);
    applyThemeVars(r, theme);
    try {
      localStorage.setItem(BOOT_THEME_KEY, JSON.stringify(bootMirror(themeChoice, followDark)));
    } catch {
      /* private mode / quota — cosmetic only */
    }
  }, [themeChoice, followDark]);

  // Apply font/size/scale CSS vars. These change on every zoom key-repeat, so
  // they must NOT drag the palette recompute or the localStorage write along.
  useEffect(() => {
    const r = document.documentElement;
    r.style.setProperty("--editor-font", fontStack(cfg.editorFont));
    r.style.setProperty("--editor-size", cfg.fontSize + "px");
    r.style.setProperty("--editor-lh", String(cfg.lineHeight));
    r.style.setProperty("--ui-scale", String(cfg.uiScale));
    r.style.setProperty("--sidebar-w", cfg.sidebarWidth + "px");
    r.style.setProperty("--editor-width", lineWidthCss(cfg.lineWidth));
  }, [cfg.editorFont, cfg.fontSize, cfg.lineHeight, cfg.uiScale, cfg.sidebarWidth, cfg.lineWidth]);

  // persist config, debounced: held settings steppers fire per key-repeat, and
  // each store.set is an IPC (a sync localStorage write in the demo). The tail
  // is flushed on unmount/pagehide so a quick quit can't drop the last change.
  const persistTimer = useRef<number | null>(null);
  const cfgRef = useRef(cfg);
  const configWriteTail = useRef<Promise<void>>(Promise.resolve());
  const persistConfig = useCallback((next: Config): Promise<void> => {
    const write = configWriteTail.current.catch(() => {}).then(() => backend.setConfig(next));
    configWriteTail.current = write;
    return write;
  }, []);
  useEffect(() => {
    cfgRef.current = cfg;
    if (!configLoaded.current) return;
    if (persistTimer.current !== null) window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => {
      persistTimer.current = null;
      void persistConfig(cfgRef.current).catch(() => {});
    }, 300);
  }, [cfg, persistConfig]);
  const flushConfig = useCallback(async (): Promise<void> => {
    if (persistTimer.current !== null) {
      window.clearTimeout(persistTimer.current);
      persistTimer.current = null;
      await persistConfig(cfgRef.current);
    }
    await configWriteTail.current;
  }, [persistConfig]);
  // The About row's "Update and restart". The state lives here, not in the
  // panel: closing Settings mid-download keeps the progress, and the ref
  // refuses a second install while one runs. Success relaunches the app.
  const [install, setInstall] = useState<InstallState>({ kind: "idle" });
  const installing = useRef(false);
  const installAndRelaunch = useCallback(async () => {
    if (installing.current) return;
    installing.current = true;
    setInstall({ kind: "working", progress: null });
    try {
      const installed = await installUpdate(
        (progress) => setInstall({ kind: "working", progress }),
        async () => {
          await Promise.allSettled([flushConfig(), session.flush()]);
        },
      );
      if (!installed) setInstall({ kind: "failed" });
    } catch {
      setInstall({ kind: "failed" });
    } finally {
      installing.current = false;
    }
  }, [flushConfig, session]);
  useEffect(() => {
    const flushAll = async () => {
      // allSettled keeps a failed config write from preventing note durability
      // (and vice versa), while guaranteeing the native close handler never throws.
      await Promise.allSettled([flushConfig(), session.flush()]);
    };
    // pagehide covers the browser/demo; WKWebView doesn't reliably fire it on a
    // native close/Cmd-Q, so the Tauri close-requested event is the real flush
    // there (without it, a theme commit + fast quit would silently revert).
    const onPageHide = () => void flushAll();
    window.addEventListener("pagehide", onPageHide);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    if (isTauri()) {
      // CAUTION: registering onCloseRequested makes Tauri core intercept the
      // native close and rely on the JS wrapper calling window.destroy() —
      // which needs `core:window:allow-destroy` in capabilities/default.json
      // (missing = the X button silently does nothing; shipped as the v1.3.0
      // bug). tauri-capabilities.test.ts pins that coupling. The handler must
      // also never throw, or destroy() is skipped and close breaks again.
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().onCloseRequested(async () => flushAll()))
        .then((u) => {
          if (disposed) u();
          else unlisten = u;
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
      window.removeEventListener("pagehide", onPageHide);
      unlisten?.();
      void disposeNativeMenus();
      void flushAll();
    };
  }, [flushConfig, session]);

  // Monotonic notebook-load token: overlapping opens/switches resolve to the
  // LATEST user pick (mirrors the Rust side's own latest-request-wins fence), so
  // a slow older open can't land its notes/path/state after a newer one.
  const notebookLoad = useRef(0);
  // Every mutating op captures the generation before its IPC and drops its UI
  // patches if a notebook switch landed meanwhile — the new notebook's scan is
  // authoritative, and patching it with the old notebook's result would plant
  // phantom rows/folders (Rust's ensure_context already fails a mid-switch
  // COMMIT; this covers a commit that landed just before the swap).
  const notebookChangedSince = (gen: number) => gen !== notebookLoad.current;
  // Drop the closed buffer's "reopen" target (a deleted note, another notebook's
  // note). A no-op while that note is the open one.
  const forgetLastNote = () => {
    const last = session.getSnapshot().lastNoteId;
    if (last) session.forgetNote(last);
  };
  const openNotebook = async (path: string, token = ++notebookLoad.current) => {
    // The token's owner releases the navigation hold a switch placed, on every
    // exit (a throw included); a superseded call leaves it to the newer owner.
    // At boot and from pickNotebook nothing is held and the release is a no-op.
    try {
      let metas: NoteMeta[];
      try {
        metas = await backend.openNotebook(path);
      } catch (e) {
        // Superseded opens fail quietly (the newer open owns the UI — a late
        // rejection must not knock boot/switch recovery into the wrong state).
        if (token !== notebookLoad.current) return;
        throw e;
      }
      // Folders ride along with the open (empty folders aren't derivable from
      // note paths); a failure here degrades to the note-derived groups.
      const folderList = await backend.listFolders().catch(() => []);
      if (token !== notebookLoad.current) return; // a newer open owns the UI
      setNotes(metas);
      setFolders(folderList);
      void backend
        .setLastNotebook(path)
        .catch((e) => flash(`couldn't remember notebook: ${cleanError(e)}`, "error"));
      // feed the switcher's recents (MRU)
      void backend
        .rememberNotebook(path)
        .catch((e) => flash(`couldn't update recents: ${cleanError(e)}`, "error"));
      setNotebookPath(path);
      setStatus("ready");
      // The previous notebook's last note is no reopen target here: its path
      // may not exist, or may name a different note in this notebook.
      forgetLastNote();
      // The backend now serves the new notebook and the sidebar lists it: opens
      // are safe again (released before the branch so an empty notebook is too).
      session.releaseNavigation();
      const remembered = readLastNote(path);
      const first = metas.some((m) => m.id === remembered) ? remembered : (metas[0]?.id ?? null);
      if (first) await session.open(first);
      else session.close();
    } finally {
      if (token === notebookLoad.current) session.releaseNavigation();
    }
  };

  // Switch to another notebook (from the switcher). A no-op when it's already open.
  const switchNotebook = async (path: string) => {
    if (path === notebookPath) return;
    // Claim the token at user-action time, not at openNotebook time — two
    // overlapping switches must resolve to the later PICK even if the earlier
    // one's flush finishes last.
    const token = ++notebookLoad.current;
    // Deactivate the outgoing buffer FIRST, synchronously (before any await): once
    // activeId is null, session.change() no-ops, so a keystroke landing in the
    // async window below — the overlay's onClose refocuses the old editor — can't
    // queue a save that would fire AFTER the index swaps and write the old note's
    // text into the NEW notebook. The pre-switch queued save survives in the
    // autosaver and flush() still lands it in the OLD notebook (the index is
    // unchanged until openNotebook).
    session.close();
    // The sidebar keeps listing the OLD notebook until openNotebook swaps it: a
    // row clicked in that window would open an old note whose autosave then
    // lands in the NEW notebook. Refuse opens until the switch settles.
    session.holdNavigation();
    try {
      await session.flush();
      if (token !== notebookLoad.current) return; // a newer switch superseded us
      try {
        await openNotebook(path, token);
      } catch (e) {
        // Superseded (incl. the Rust side rejecting an out-of-date open): the
        // newer switch owns the UI and the folder isn't at fault — do nothing.
        if (token !== notebookLoad.current) return;
        // a folder that's gone shouldn't linger in recents; best-effort cleanup —
        // the open failure is already toasted below
        void backend.removeRecentNotebook(path).catch(() => {});
        // Released here, not in the finally: reopenLast() calls open() now.
        session.releaseNavigation();
        session.reopenLast(); // the old backend context remains authoritative when open fails
        flash(`couldn't open notebook: ${cleanError(e)}`, "error");
      }
    } finally {
      // Only the token's owner releases: a superseded switch leaves the hold
      // to the newer one, which releases it on its own exit.
      if (token === notebookLoad.current) session.releaseNavigation();
    }
  };
  // Switcher "Open folder…": native dialog → switch to the chosen folder.
  const pickAndSwitchNotebook = async () => {
    const path = await backend.pickNotebook();
    if (path) await switchNotebook(path);
  };
  // Switcher "New notebook…": create the folder, then open it (empty → empty state).
  const createNotebook = async (parent: string, name: string) => {
    try {
      const path = await backend.createNotebook(parent, name);
      await switchNotebook(path);
    } catch (e) {
      flash(`couldn't create notebook: ${cleanError(e)}`, "error");
    }
  };

  // boot: load config + last notebook in parallel (independent reads)
  useEffect(() => {
    (async () => {
      const [stored, last] = await Promise.all([
        backend.getConfig().catch(() => null),
        backend.getLastNotebook().catch(() => null),
      ]);
      if (stored) {
        // Pre-themes configs stored theme:"light"|"dark" — normalize the alias
        // (or any unknown id) to a canonical theme id so raw comparisons (e.g.
        // the picker's is-current marker) work and the store converges.
        const theme = typeof stored.theme === "string" ? resolveThemeId(stored.theme) : null;
        // The system slots must name a real theme; anything else keeps the default.
        const slot = (v: unknown, fallback: string) =>
          (typeof v === "string" && resolveConcreteThemeId(v)) || fallback;
        setCfg((c) => ({
          ...c,
          ...stored,
          theme: theme ?? c.theme,
          lightTheme: slot(stored.lightTheme, c.lightTheme),
          darkTheme: slot(stored.darkTheme, c.darkTheme),
          chords: sanitizeChordOverrides(stored.chords),
          lineWidth:
            typeof stored.lineWidth === "number" && Number.isFinite(stored.lineWidth)
              ? clampLineWidth(stored.lineWidth)
              : c.lineWidth,
          spellcheck: typeof stored.spellcheck === "boolean" ? stored.spellcheck : c.spellcheck,
        }));
      } else if (last) {
        // A notebook but no stored config = a pre-onboarding install that never
        // touched Settings. Those users lived on the old vim-on default — keep
        // them there instead of silently de-vimming on upgrade (the vim-off
        // default is for NEW users; this write persists on their next change).
        setCfg((c) => ({ ...c, vimMode: true }));
      }
      configLoaded.current = true;
      // Automatic update check — native only (the web/demo never phones home) and
      // only when the setting is on (default). Fire-and-forget so it never blocks
      // first paint; throttled to once/24h, restoring the cached result otherwise.
      if (isTauri() && (stored?.autoUpdateCheck ?? CONFIG_DEFAULTS.autoUpdateCheck)) {
        const cache = readUpdateCache();
        if (cache && !dueForCheck(Date.now(), cache.ts)) {
          if (cache.latest && isNewer(cache.latest, version)) {
            setUpdate({ kind: "available", latest: cache.latest });
          }
        } else {
          void checkForUpdate(version).then((r) => {
            setUpdate(r);
            // don't arm the throttle on a failed probe (see runUpdateCheck).
            if (r.kind !== "error")
              writeUpdateCache({
                ts: Date.now(),
                latest: r.kind === "available" ? r.latest : version,
              });
          });
        }
      }
      // A brand-new user (no stored config, no notebook) gets the one-time
      // vim/plain-keyboard choice before anything else. Picking it persists the
      // config, so the gate never fires again.
      if (isFirstLaunch(stored, last)) setOnboarding(true);
      try {
        if (last) await openNotebook(last);
        else setStatus("no-notebook");
      } catch (e) {
        // The picker alone read as "you never had a notebook"; say which
        // folder failed and why (moved, renamed, unplugged drive).
        if (last) flash(`couldn't open ${folderName(last)}: ${cleanError(e)}`, "error");
        setStatus("no-notebook");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // react to external notebook changes (other editors, git, sync). The session
  // reconciles the active buffer against disk reading its own live id, so the
  // watcher needs no stale-closure indirection.
  useEffect(() => {
    let un: (() => void) | null = null;
    let cancelled = false;
    backend
      .watchNotebook(() => {
        // Fence like every mutating op: a listNotes()/listFolders() in flight
        // across a notebook switch must not plant the OLD notebook's rows.
        const gen = notebookLoad.current;
        const stale = () => notebookChangedSince(gen);
        void session.reconcile(stale);
        void refreshFolders(stale); // external mkdir/rmdir/mv-dir refreshes the groups too
      })
      .then((u) => {
        if (cancelled) u();
        else un = u;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      un?.();
    };
  }, [session, refreshFolders]);

  // "Opened, but degraded": a failed watcher start means external edits are
  // never picked up (and get overwritten by the next autosave); a failed asset
  // scope grant means relative-path images render broken. Both used to be an
  // eprintln nobody sees in a bundled app.
  useEffect(() => {
    let un: (() => void) | null = null;
    let cancelled = false;
    backend
      .watchDegraded((d) => {
        const what =
          d.kind === "watcher"
            ? "external changes to this notebook won't be detected"
            : d.kind === "asset-scope"
              ? "images in this notebook may not display"
              : "a notebook feature is unavailable";
        flash(`${what}: ${cleanError(d.message)}`, "error");
      })
      .then((u) => {
        if (cancelled) u();
        else un = u;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      un?.();
    };
  }, [flash]);

  const pickNotebook = async () => {
    const path = await backend.pickNotebook();
    if (path) {
      setStatus("boot");
      try {
        await openNotebook(path);
      } catch (e) {
        flash(`couldn't open ${folderName(path)}: ${cleanError(e)}`, "error");
        setStatus("no-notebook");
      }
    }
  };

  const openFinder = (mode: FinderMode) => setFinder({ mode });
  // Stable identities: the Finder derives its memo'd rows' onPick from onOpen,
  // so a fresh closure here would re-render every visible result row whenever
  // App re-renders with the finder open (e.g. a toast landing).
  const closeFinder = useCallback(() => {
    setFinder(null);
    setRefocus((r) => r + 1);
  }, []);
  const openFromFinder = useCallback(
    async (path: string, line: number) => {
      setFinder(null);
      // Picking the note that is already open keeps its buffer: open() would
      // remount the editor and throw the caret to the top. A grep hit with a
      // line still reopens, since the jump only runs on mount.
      if (!(line > 0) && path === session.getSnapshot().activeId) {
        setRefocus((r) => r + 1);
        return;
      }
      await session.open(path, line && line > 0 ? line : 0);
      setRefocus((r) => r + 1);
    },
    [session],
  );

  // open an external URL under the cursor (gx / :follow / Mod-click)
  const onOpenUrl = (url: string) => {
    void openExternal(url).then((ok) => {
      if (!ok) flash(`can't open: ${url}`, "error");
    });
  };

  const openConfig = () => {
    setSettingsOpen(false);
    session.openConfig(serializeConfig(cfg));
  };
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const openNotebookSwitcher = useCallback(() => setNotebookSwitcherOpen(true), []);
  const closeSettings = () => {
    setSettingsOpen(false);
    setRefocus((r) => r + 1);
  };
  const setCfgPatch = (patch: Partial<Config>) => setCfg((c) => ({ ...c, ...patch }));

  // Resolve the first-launch choice: set vim on/off and dismiss the gate. Writing
  // cfg (configLoaded is true by boot's end) persists it, so it never shows again.
  const finishOnboarding = (vim: boolean) => {
    setOnboarding(false);
    setCfg((c) => ({ ...c, vimMode: vim }));
    flash(vim ? "vim mode on" : "plain keyboard mode on");
    setRefocus((r) => r + 1);
  };
  const toggleNav = () => {
    setNavOpen((v) => !v);
    setRefocus((r) => r + 1);
  };
  // :sidebar / Mod-Shift-e: open the sidebar if it is collapsed and move focus
  // into the note list. It goes through `refocus` + `sidebarReturn` (see
  // sidebarTree below) rather than bumping the list's token directly: run from
  // the palette, the palette's close bumps `refocus` in the same commit, and
  // the editor's refocus effect would take focus back from the list.
  const focusSidebar = () => {
    setNavOpen(true);
    sidebarReturn.current = true;
    setRefocus((r) => r + 1);
  };
  // Create/delete patch the sidebar list locally — the meta (or the removal) is
  // already known, so refetching all N metas over IPC is wasted; the watcher's
  // reconcile() remains the eventual-consistency backstop. (Create lives in the
  // folders block below — a new note lands in the open note's folder.)

  // Delete any note by id — the active buffer (via :rm / <Space>d) or a
  // right-clicked sidebar row. Deleting the active note drops its queued save (so
  // it can't resurrect the file) and opens the next note; deleting an inactive
  // note leaves the current buffer untouched.
  // The note goes to the OS trash. `permanent` is set only by the second
  // confirm, after the trash refused it (TrashUnavailableError: nothing was
  // removed, so the note stays put and the user decides).
  const deleteNoteById = async (id: string, permanent = false) => {
    const wasActive = s.status === "note" && s.activeId === id;
    const title = notesRef.current.find((n) => n.id === id)?.title ?? id;
    // The buffer under the config overlay / remembered after :q still has this
    // id: its queued autosave would recreate the file after the delete, and its
    // :q target would point at a dead path (the heldNoteId rule move/rename use).
    const held = heldNoteId() === id;
    // Picked from the rows the user is looking at, before the IPC: the next
    // note below the deleted one, else the one above.
    const pick = wasActive ? adjacentSurvivor(rows, id, (x) => x === id) : null;
    const gen = notebookLoad.current;
    try {
      if (held) await session.cancelAutosave();
      await backend.deleteNote(id, { permanent });
      if (notebookChangedSince(gen)) return;
      // Filter + stable re-sort ≙ the old listNotes refetch (see insertMeta).
      // Functional + ref-based: a row patched during the delete IPC (autosave
      // meta, rename swap) must not be reverted by a pre-await snapshot.
      setNotes((ns) => ns.filter((n) => n.id !== id).sort(metaOrder));
      if (wasActive) {
        const remaining = notesRef.current.filter((n) => n.id !== id).sort(metaOrder);
        // The pick may have vanished during the IPC (a watcher refresh).
        const next = remaining.some((n) => n.id === pick) ? pick : (remaining[0]?.id ?? null);
        if (next) await session.open(next);
        else {
          session.close();
          session.forgetNote(id); // nothing to reopen: the note is gone
        }
      } else if (held) {
        session.forgetNote(id);
      }
      flash(permanent ? `Deleted “${title}”` : `Moved “${title}” to ${TRASH}`);
    } catch (e) {
      const stale = notebookChangedSince(gen);
      if (held && !stale) session.resumeAutosave();
      if (!permanent && !stale && isTrashUnavailable(e)) {
        sidebarReturn.current = deleteFromList.current;
        setPendingPermanent({ kind: "note", id, title });
      } else flash(`delete failed: ${cleanError(e)}`, "error");
    }
  };

  // Open the confirm modal for a note; the modal's confirm runs the delete.
  const requestDelete = useCallback(
    (id: string, title: string) => {
      deleteFromList.current = false;
      setPendingDelete({ id, title });
    },
    [setPendingDelete],
  );

  const deleteActive = () => {
    if (s.status === "note" && s.activeId) requestDelete(s.activeId, s.title ?? "this note");
  };

  // Duplicate a note → a "<title> copy" sibling; open the copy so it's ready to edit.
  const duplicateNote = async (id: string) => {
    const gen = notebookLoad.current;
    try {
      if (s.status === "note" && s.activeId === id) await session.flush();
      const meta = await backend.duplicateNote(id);
      if (notebookChangedSince(gen)) return;
      setNotes((ns) => insertMeta(ns, meta));
      await session.open(meta.id);
      flash("note duplicated");
    } catch (e) {
      flash(`duplicate failed: ${cleanError(e)}`, "error");
    }
  };

  const revealNote = (id: string) => {
    void backend.revealNote(id).catch((e) => flash(`couldn't reveal: ${cleanError(e)}`, "error"));
  };

  // Open the rename input modal for a note; the modal's confirm runs the rename.
  const requestRename = useCallback(
    (id: string, title: string) => setPendingRename({ id, title }),
    [setPendingRename],
  );

  // Set a note's title (rewrites the body + renames the file). If it's the open
  // buffer, flush pending edits first (the retitle rewrites the file), then reopen
  // at the new id so the editor reflects the new title.
  const renameNote = async (id: string, newTitle: string) => {
    // An unchanged name is not a rename: the retitle would still rewrite the
    // file (an mtime bump reorders the sidebar) and remount the editor.
    // Compared against the LIVE title, which an autosave may have changed
    // since the dialog opened.
    const current = notesRef.current.find((n) => n.id === id)?.title;
    if (current !== undefined && newTitle.trim() === current.trim()) return;
    const wasActive = s.status === "note" && s.activeId === id;
    const gen = notebookLoad.current;
    try {
      if (wasActive) {
        await session.flush();
        // Pause autosave across the rewrite (same machinery as delete): a
        // keystroke landing during the retitle IPC would queue a save pinned to
        // the OLD path, which would fire after the reopen and resurrect the
        // renamed-away file on disk.
        await session.cancelAutosave();
      }
      const meta = await backend.retitleNote(id, newTitle);
      if (notebookChangedSince(gen)) return;
      setNotes((ns) => ns.map((n) => (n.id === id ? meta : n)).sort(metaOrder));
      if (wasActive) await session.open(meta.id);
      flash("note renamed");
    } catch (e) {
      if (wasActive) session.resumeAutosave();
      flash(`rename failed: ${cleanError(e)}`, "error");
    }
  };

  // Set a note's pinned flag. The backend rewrites the note's frontmatter, so
  // this is a body-changing operation: flush the open buffer first (or the flush
  // would race the rewrite), and reopen afterwards so the editor picks up the new
  // frontmatter. Without the reopen the buffer would still hold the pre-pin text
  // and the next autosave would quietly unpin the note.
  const setNotePinned = async (id: string, pinned: boolean) => {
    // Already in the requested state (`:pin` on a pinned note): the backend
    // writes nothing, so skip the flush + reopen too — a remount here would
    // throw the cursor back to the top of the note for no reason at all.
    if (notes.find((n) => n.id === id)?.pinned === pinned) {
      flash(pinned ? "note pinned" : "note unpinned");
      return;
    }
    const wasActive = s.status === "note" && s.activeId === id;
    const gen = notebookLoad.current;
    try {
      if (wasActive) {
        await session.flush();
        // Pause autosave across the rewrite (same machinery as delete): a
        // keystroke landing during the setPinned IPC would queue pre-pin text
        // that fires after the reopen and silently unpins the file on disk
        // while the sidebar still shows it pinned.
        await session.cancelAutosave();
      }
      const meta = await backend.setPinned(id, pinned);
      if (notebookChangedSince(gen)) return;
      setNotes((ns) => ns.map((n) => (n.id === id ? meta : n)).sort(metaOrder));
      if (wasActive) await session.open(meta.id);
      flash(pinned ? "note pinned" : "note unpinned");
    } catch (e) {
      if (wasActive) session.resumeAutosave();
      flash(`${pinned ? "pin" : "unpin"} failed: ${cleanError(e)}`, "error");
    }
  };

  const setActivePinned = (pinned: boolean) => {
    if (s.status === "note" && s.activeId) void setNotePinned(s.activeId, pinned);
  };

  // ── folders ────────────────────────────────────────────────────────
  // Sorted-insert a folder locally (allDirs completes any missing ancestors at
  // render time; the backend registered them too).
  const addFolderLocal = (dir: string) => {
    if (!dir) return;
    setFolders((prev) => (prev.includes(dir) ? prev : [...prev, dir].sort()));
  };

  // The note whose buffer an id-changing op must protect: the OPEN note, or the
  // note parked under the config overlay / closed by :q — its queued autosave
  // and the "reopen" target still point at the old id. (session.migrateId is
  // a no-op for unrelated ids, so it always runs on success.)
  const heldNoteId = (): string | null => (s.status === "note" ? s.activeId : s.lastNoteId);

  // Move a note into another folder ("" = root). Moving the OPEN note migrates
  // the buffer's id in place — a move never rewrites body bytes and editorKey
  // excludes activeId, so there is NO remount and the cursor survives; autosave
  // pauses across the IPC so a keystroke can't resurrect the old path.
  // Resolves to the folder the note landed in (the disk's spelling), or null
  // on failure (already toasted). Toasts nothing on success — the callers say
  // what happened (one move, or a group of them).
  const moveNoteTo = async (id: string, dir: string): Promise<string | null> => {
    const gen = notebookLoad.current;
    const held = heldNoteId() === id;
    try {
      if (held) {
        await session.flush();
        await session.cancelAutosave();
      }
      const meta = await backend.moveNote(id, dir);
      if (notebookChangedSince(gen)) return null;
      // Always the RETURNED meta — a destination collision may have -N'd the
      // stem, and the folder comes back spelled the way the disk has it.
      const landed = noteDir(meta.path);
      setNotes((ns) => ns.map((n) => (n.id === id ? meta : n)).sort(metaOrder));
      if (landed) {
        addFolderLocal(landed);
        expandFolder(landed); // the note must land somewhere visible
      }
      session.migrateId(id, meta);
      if (held) session.resumeAutosave();
      return landed;
    } catch (e) {
      if (held && !notebookChangedSince(gen)) session.resumeAutosave();
      flash(`move failed: ${cleanError(e)}`, "error");
      return null;
    }
  };
  const moveNote = async (id: string, dir: string) => {
    if (noteDir(id) === dir) {
      flash(`already in ${dir || "the notebook root"}`);
      return;
    }
    const landed = await moveNoteTo(id, dir);
    if (landed !== null) flash(`moved to ${landed || "notebook root"}`);
  };

  // Drop-on-note: a NEW folder (`folder` is the full rel, parent included)
  // and every listed note moved into it — sequentially, since one of them may
  // be the open buffer (moveNoteTo pauses its autosave across the IPC). The
  // folder is created first so a failed move still leaves the place the user
  // named; createFolder is idempotent, so naming an EXISTING folder just
  // gathers the notes there.
  const groupNotes = async (ids: string[], folder: string) => {
    const rel = await createFolder(folder);
    if (rel === null) return;
    let moved = 0;
    for (const id of ids) if ((await moveNoteTo(id, rel)) !== null) moved++;
    if (moved === ids.length) flash(`${moved} notes moved to ${rel}`);
    else if (moved) flash(`${moved} of ${ids.length} notes moved to ${rel}`, "error");
  };

  // A completed sidebar drag — ONE stable identity (the memo'd Sidebar). The
  // drop itself only ASKS: a move confirms in a modal (Enter is the
  // go-ahead), a group prompts for the new folder's name. Titles come from
  // the live list, so the dialogs can name both notes.
  const [pendingDrop, setPendingDrop] = useState<
    | { kind: "move"; id: string; title: string; dir: string }
    | { kind: "group"; id: string; title: string; targetId: string; targetTitle: string }
    | null
  >(null);
  const onDropNote = useCallback(
    (drop: NoteDrop) => {
      const titleOf = (id: string) => notesRef.current.find((n) => n.id === id)?.title ?? id;
      if (drop.kind === "move") {
        setPendingDrop({ kind: "move", id: drop.id, title: titleOf(drop.id), dir: drop.dir });
      } else {
        setPendingDrop({
          kind: "group",
          id: drop.id,
          title: titleOf(drop.id),
          targetId: drop.targetId,
          targetTitle: titleOf(drop.targetId),
        });
      }
    },
    [setPendingDrop],
  );

  const requestMove = useCallback(
    (id: string, title: string) => setPendingMove({ id, title }),
    [setPendingMove],
  );
  const moveActive = () => {
    if (s.status === "note" && s.activeId) requestMove(s.activeId, s.title ?? "");
  };

  // Create a folder; resolves to its canonical rel dir, null on failure (the
  // move picker's create-and-move keys off that).
  const createFolder = async (dir: string): Promise<string | null> => {
    const gen = notebookLoad.current;
    try {
      const rel = await backend.createFolder(dir);
      if (notebookChangedSince(gen)) return null;
      addFolderLocal(rel);
      return rel;
    } catch (e) {
      flash(`couldn't create folder: ${cleanError(e)}`, "error");
      return null;
    }
  };
  const createFolderRef = useRef(createFolder);
  useEffect(() => {
    createFolderRef.current = createFolder;
  });
  const onCreateFolder = useCallback((dir: string) => createFolderRef.current(dir), []);

  // Create a note. `dir` names the folder ("" = root); omitted = the OPEN note's
  // folder — a note started while working inside `journal/` belongs beside its
  // siblings, not at the root (New note button, Mod-n, :new). The folder
  // header's "New note here" passes its dir explicitly.
  const createNoteIn = async (dir?: string) => {
    const target = dir ?? (s.status === "note" && s.activeId ? noteDir(s.activeId) : "");
    const gen = notebookLoad.current;
    try {
      const meta = await backend.createNote(undefined, target || undefined);
      if (notebookChangedSince(gen)) return;
      const landed = noteDir(meta.path); // the disk's spelling of the folder
      setNotes((ns) => insertMeta(ns, meta));
      if (landed) {
        addFolderLocal(landed);
        expandFolder(landed);
      }
      await session.open(meta.id, 0, { fresh: true });
      if (landed) flash(`new note in ${landed}`);
    } catch (e) {
      flash(`couldn't create note: ${cleanError(e)}`, "error");
    }
  };
  const createNote = () => createNoteIn();

  // Rename a folder's last segment. Every contained note's id changes; the
  // whole subtree is patched locally with rewritePrefix (collision-free by
  // construction — the directory moved atomically), and the open buffer inside
  // it migrates its id exactly like a move.
  const renameFolder = async (dir: string, name: string) => {
    // Same name, nothing to do. Exact compare: a case-only change is a rename.
    if (name.trim() === dir.slice(dir.lastIndexOf("/") + 1)) return;
    const heldId = heldNoteId();
    const held = !!heldId && heldId.startsWith(dir + "/");
    const gen = notebookLoad.current;
    try {
      if (held) {
        await session.flush();
        await session.cancelAutosave();
      }
      const newDir = await backend.renameFolder(dir, name);
      if (notebookChangedSince(gen)) return;
      if (newDir !== dir) {
        setNotes((ns) =>
          ns.map((n) => {
            const np = rewritePrefix(n.path, dir, newDir);
            return np === n.path ? n : { ...n, id: np, path: np };
          }),
        ); // order untouched: a folder rename changes no updated/pinned
        setFolders((prev) => [...new Set(prev.map((f) => rewritePrefix(f, dir, newDir)))].sort());
        setAndPersistCollapsed((next) => {
          for (const d of [...next]) {
            const nd = rewritePrefix(d, dir, newDir);
            if (nd !== d) {
              next.delete(d);
              next.add(nd);
            }
          }
        });
        if (held && heldId) {
          const newId = rewritePrefix(heldId, dir, newDir);
          // migrateId needs the id (plus the title for the on-screen buffer);
          // a meta missing from the list (a watcher reload racing us) must not
          // strand the buffer on a dead id, so synthesize one in that case.
          const old = notesRef.current.find((n) => n.id === heldId) ?? {
            id: heldId,
            path: heldId,
            title: s.title ?? "",
            tags: [],
            created: null,
            updated: 0,
            pinned: false,
          };
          session.migrateId(heldId, { ...old, id: newId, path: newId });
        }
      }
      if (held) session.resumeAutosave();
      flash(`folder renamed to ${newDir}`);
    } catch (e) {
      if (held && !notebookChangedSince(gen)) session.resumeAutosave();
      flash(`rename failed: ${cleanError(e)}`, "error");
    }
  };

  // Recursive folder delete, behind a ConfirmDialog stating the note count.
  const requestFolderDelete = useCallback(
    (dir: string) => {
      deleteFromList.current = false;
      // Open the dialog immediately with the indexed-note count, then refine it
      // with a real walk: remove_dir_all takes attachments and dotfiles too.
      const noteCount = notesRef.current.filter((n) => n.path.startsWith(dir + "/")).length;
      setPendingFolderDelete({ dir, contents: { notes: noteCount, otherFiles: 0, dirs: 0 } });
      void backend
        .folderContents(dir)
        .then((contents) =>
          setPendingFolderDelete((cur) => (cur && cur.dir === dir ? { dir, contents } : cur)),
        )
        .catch(() => {}); // keep the provisional count; the dialog still works
    },
    [setPendingFolderDelete],
  );

  // Like deleteNoteById: to the OS trash, `permanent` only from the second
  // confirm after the trash refused the folder.
  const deleteFolder = async (dir: string, permanent = false) => {
    const prefix = dir + "/";
    const wasActiveInside = s.status === "note" && !!s.activeId && s.activeId.startsWith(prefix);
    // Same held-note rule as deleteNoteById: a note parked under the config
    // overlay (or remembered after :q) that lives in this folder must drop its
    // queued save too, or it recreates the file the recursive delete removed.
    const heldId = heldNoteId();
    const heldInside = !!heldId && heldId.startsWith(prefix);
    const pick = wasActiveInside
      ? adjacentSurvivor(rows, s.activeId, (x) => x.startsWith(prefix))
      : null;
    const gen = notebookLoad.current;
    try {
      if (heldInside) await session.cancelAutosave();
      await backend.deleteFolder(dir, { permanent });
      if (notebookChangedSince(gen)) return;
      setNotes((ns) => ns.filter((n) => !n.path.startsWith(prefix)).sort(metaOrder));
      setFolders((prev) => prev.filter((f) => f !== dir && !f.startsWith(prefix)));
      setAndPersistCollapsed((next) => {
        for (const d of [...next]) if (d === dir || d.startsWith(prefix)) next.delete(d);
      });
      if (wasActiveInside) {
        // Mirror deleteNoteById: navigate to the next surviving note (which
        // discards the paused edits) or close to the empty state.
        const remaining = notesRef.current
          .filter((n) => !n.path.startsWith(prefix))
          .sort(metaOrder);
        const next = remaining.some((n) => n.id === pick) ? pick : (remaining[0]?.id ?? null);
        if (next) await session.open(next);
        else {
          session.close();
          if (heldId) session.forgetNote(heldId); // nothing to reopen: the folder is gone
        }
      } else if (heldInside && heldId) {
        session.forgetNote(heldId);
      }
      flash(permanent ? `Deleted folder “${dir}”` : `Moved folder “${dir}” to ${TRASH}`);
    } catch (e) {
      const stale = notebookChangedSince(gen);
      if (heldInside && !stale) session.resumeAutosave();
      if (!permanent && !stale && isTrashUnavailable(e)) {
        sidebarReturn.current = deleteFromList.current;
        setPendingPermanent({ kind: "folder", dir });
      } else flash(`delete failed: ${cleanError(e)}`, "error");
    }
  };

  // Right-click a folder header (or its ⋯ kebab) → the folder menu. Native OS
  // menu in Tauri, the themed in-app ContextMenu in the web/demo build — thin
  // dispatchers over the same handlers, like the note menu.
  const createNoteInRef = useRef(createNoteIn);
  useEffect(() => {
    createNoteInRef.current = createNoteIn;
  });
  const openFolderMenu = useCallback(
    (dir: string, x: number, y: number) => {
      if (!isTauri()) {
        setFolderMenu({ dir, x, y });
        return;
      }
      void showFolderContextMenu(
        dir,
        {
          onNewNote: (d) => void createNoteInRef.current(d),
          onNewSubfolder: (d) => setPendingNewFolder({ parent: d }),
          onRename: (d) => setPendingFolderRename({ dir: d }),
          onDelete: requestFolderDelete,
          onCollapseAll: collapseAll,
          onExpandAll: expandAll,
        },
        { x, y },
      );
    },
    [requestFolderDelete, collapseAll, expandAll],
  );
  const closeFolderMenu = useCallback(() => {
    setFolderMenu(null);
    setRefocus((r) => r + 1);
  }, []);

  const renameActive = () => {
    if (s.status === "note" && s.activeId) requestRename(s.activeId, s.title ?? "");
  };
  const duplicateActive = () => {
    if (s.status === "note" && s.activeId) void duplicateNote(s.activeId);
  };
  const revealActive = () => {
    if (s.status === "note" && s.activeId) revealNote(s.activeId);
  };

  const closePalette = () => {
    setPaletteOpen(false);
    setRefocus((r) => r + 1);
  };
  const closeCmdSearch = () => {
    setCmdSearchOpen(false);
    setRefocus((r) => r + 1);
  };
  // The theme picker and the shortcuts sheet opened FROM Settings close back
  // into Settings, not into the editor. Set by the Settings buttons, spent by
  // the next close, so the same overlays opened by a chord still close to the
  // editor.
  const backToSettings = useRef(false);
  const openFromSettings = (open: () => void) => {
    setSettingsOpen(false);
    backToSettings.current = true;
    open();
  };
  const closeToSettingsOrEditor = () => {
    if (backToSettings.current) {
      backToSettings.current = false;
      setSettingsOpen(true);
    } else {
      setRefocus((r) => r + 1);
    }
  };
  const closeCheatsheet = () => {
    setCheatsheetOpen(false);
    closeToSettingsOrEditor();
  };
  const closeThemePicker = () => {
    setThemePickerOpen(false);
    closeToSettingsOrEditor();
  };
  const closeNotebookSwitcher = () => {
    setNotebookSwitcherOpen(false);
    setRefocus((r) => r + 1);
  };

  // Step to the adjacent note in the sidebar (Mod-j / Mod-k) — VISUAL order:
  // the flattened row model, skipping folder headers and notes hidden inside
  // collapsed groups; if the open note's own group was collapsed under it, the
  // step resumes from that group's position. Clamps at the ends; opening
  // flushes any pending save of the outgoing buffer.
  const stepNote = (delta: number) => {
    const next = stepVisibleNote(rows, s.activeId, delta);
    if (next) void session.open(next);
  };

  // The folder-scoped commands act on the OPEN note's folder.
  const withActiveFolder = (run: (dir: string) => void) => {
    const dir = s.status === "note" && s.activeId ? noteDir(s.activeId) : "";
    if (dir) run(dir);
    else flash("the open note isn't in a folder", "error");
  };

  // Mod± / Mod-Shift± zoom. Clamps mirror the settings-panel steppers; the CSS
  // vars apply live (no remount) and the debounced persist coalesces key-repeat.
  const bumpFont = (d: number) => {
    const fontSize =
      d === 0 ? CONFIG_DEFAULTS.fontSize : Math.max(16, Math.min(28, cfg.fontSize + d));
    setCfgPatch({ fontSize });
    flash(`font size ${fontSize}px`);
  };
  const bumpUi = (d: number) => {
    const uiScale =
      d === 0
        ? CONFIG_DEFAULTS.uiScale
        : Math.max(0.9, Math.min(1.3, Math.round((cfg.uiScale + d) * 20) / 20));
    setCfgPatch({ uiScale });
    flash(`interface ${Math.round(uiScale * 100)}%`);
  };

  const onCommand = (c: AppCommand) => {
    if (c === "find") openFinder("all");
    else if (c === "grep") openFinder("content");
    else if (c === "notebooks") setNotebookSwitcherOpen(true);
    else if (c === "nav") toggleNav();
    else if (c === "focusSidebar") focusSidebar();
    else if (c === "settings") openSettings();
    else if (c === "theme") setThemePickerOpen("theme");
    else if (c === "config") openConfig();
    else if (c === "palette") setPaletteOpen(true);
    else if (c === "commands") setCmdSearchOpen(true);
    else if (c === "cheatsheet") setCheatsheetOpen(true);
    else if (c === "new") void createNote();
    else if (c === "delete") deleteActive();
    else if (c === "duplicate") duplicateActive();
    else if (c === "rename") renameActive();
    else if (c === "pin") setActivePinned(true);
    else if (c === "unpin") setActivePinned(false);
    else if (c === "move") moveActive();
    else if (c === "newFolder") setPendingNewFolder({ parent: "" });
    else if (c === "renameFolder") withActiveFolder((dir) => setPendingFolderRename({ dir }));
    else if (c === "deleteFolder") withActiveFolder(requestFolderDelete);
    else if (c === "toggleFolder") withActiveFolder(toggleFolder);
    else if (c === "collapseAll") collapseAll();
    else if (c === "expandAll") expandAll();
    else if (c === "reveal") revealActive();
    else if (c === "reopen") session.reopenLast();
    else if (c === "nextNote") stepNote(1);
    else if (c === "prevNote") stepNote(-1);
    else if (c === "fontUp") bumpFont(1);
    else if (c === "fontDown") bumpFont(-1);
    else if (c === "fontReset") bumpFont(0);
    else if (c === "uiUp") bumpUi(0.05);
    else if (c === "uiDown") bumpUi(-0.05);
    else if (c === "uiReset") bumpUi(0);
    else {
      const exhaustive: never = c;
      return exhaustive;
    }
  };

  // Run a command chosen from the searchable palette. AppCommands via onCommand,
  // quit via the session, and other editor actions (table ops) through the
  // editor's registered dispatch — silently a no-op with no editor mounted
  // (empty state / config buffer).
  const runPaletteCommand = (cmd: Command) => {
    if (cmd.command) onCommand(cmd.command);
    else if (cmd.editor === "quit") session.quit();
    else if (cmd.editor) editorDispatchRef.current?.(cmd);
  };

  // Chords when no editor is focused (empty state / picker). Disabled while any
  // overlay is open so it never steals keys from a panel that owns its own focus.
  useGlobalChords({
    enabled: !(
      onboarding ||
      finder ||
      paletteOpen ||
      cmdSearchOpen ||
      cheatsheetOpen ||
      settingsOpen ||
      themePickerOpen ||
      notebookSwitcherOpen ||
      pendingDelete ||
      pendingRename ||
      pendingMove ||
      pendingDrop ||
      pendingNewFolder ||
      pendingFolderRename ||
      pendingFolderDelete ||
      pendingPermanent ||
      noteMenu ||
      folderMenu
    ),
    overrides: cfg.chords,
    run: onCommand,
  });

  // Stable handles for the memoized sidebar (so autosaves/toasts re-render rows,
  // not the whole tree).
  // Clicking the row of the ALREADY-open note must not re-open it: open() never
  // short-circuits (it bumps navSeq → editor remount → caret reset, and records
  // frecency), so a same-id click — including the two clicks that precede a
  // double-click-rename — just hands focus back to the editor instead.
  const activeIdRef = useRef(s.activeId);
  useEffect(() => {
    activeIdRef.current = s.activeId;
  });
  const openNote = useCallback(
    (id: string) => {
      if (id === activeIdRef.current) {
        setRefocus((r) => r + 1);
        return;
      }
      void session.open(id);
    },
    [session],
  );
  const onNewNote = useCallback(() => void createNoteInRef.current(), []);
  const onNewFolder = useCallback(() => setPendingNewFolder({ parent: "" }), [setPendingNewFolder]);
  // The sidebar tree's keyboard actions. A rename or delete started from the
  // list returns focus to the list when its dialog closes (every dialog close
  // bumps `refocus`, which would otherwise send focus to the editor), so a
  // keyboard user can keep working down the list. `sidebarReturn` is set by
  // those in-app dialogs, which always close through setRefocus, and by
  // focusSidebar. This parent effect runs after the editor's refocus effect,
  // so the list's focus lands last.
  useEffect(() => {
    if (!sidebarReturn.current) return;
    sidebarReturn.current = false;
    setSidebarFocus((n) => n + 1);
  }, [refocus]);
  const sidebarTree = useMemo<TreeActions>(
    () => ({
      focusToken: sidebarFocus,
      onRename: (id, title) => {
        sidebarReturn.current = true;
        requestRename(id, title);
      },
      onDelete: (id, title) => {
        sidebarReturn.current = true;
        requestDelete(id, title);
        deleteFromList.current = true;
      },
      onFolderRename: (dir) => {
        sidebarReturn.current = true;
        setPendingFolderRename({ dir });
      },
      onFolderDelete: (dir) => {
        sidebarReturn.current = true;
        requestFolderDelete(dir);
        deleteFromList.current = true;
      },
      onLeave: () => setRefocus((r) => r + 1),
    }),
    [sidebarFocus, requestRename, requestDelete, requestFolderDelete, setPendingFolderRename],
  );
  // setNotePinned/duplicateNote close over fresh notes/session state each
  // render, but their consumers (the memo'd rows' pin toggle AND the
  // once-created native context menu) need ONE stable identity — so both are
  // read through latest-refs. Without this the native menu ran first-render
  // closures: `wasActive` was always false, so pinning the open note skipped
  // the flush+reopen and the next autosave silently wrote the pin away.
  const setNotePinnedRef = useRef(setNotePinned);
  const duplicateNoteRef = useRef(duplicateNote);
  useEffect(() => {
    setNotePinnedRef.current = setNotePinned;
    duplicateNoteRef.current = duplicateNote;
  });
  const onTogglePin = useCallback(
    (id: string, pinned: boolean) => void setNotePinnedRef.current(id, !pinned),
    [],
  );
  // Right-click a note row (or its ⋯ kebab) → a context menu. Native OS menu in
  // Tauri; the themed in-app ContextMenu in the web/demo build. Both are thin
  // dispatchers over the SAME handlers; "Delete" routes through the confirm
  // modal exactly like :rm.
  const openNoteMenu = useCallback(
    (id: string, title: string, pinned: boolean, x: number, y: number) => {
      if (!isTauri()) {
        setNoteMenu({ id, title, pinned, x, y });
        return;
      }
      void showNoteContextMenu(
        id,
        title,
        pinned,
        {
          onOpen: openNote,
          onReveal: revealNote,
          onDuplicate: (nid) => void duplicateNoteRef.current(nid),
          onMove: requestMove,
          onRename: requestRename,
          onTogglePin: (nid, next) => void setNotePinnedRef.current(nid, next),
          onDelete: requestDelete,
        },
        { x, y },
      );
    },
    // revealNote only captures the stable `flash`; the state-reading handlers go
    // through the latest-refs above, so this memo can never serve stale closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openNote, requestMove, requestRename, requestDelete],
  );
  const closeNoteMenu = useCallback(() => {
    setNoteMenu(null);
    setRefocus((r) => r + 1); // like every other overlay closer — don't strand focus on <body>
  }, []);
  // Commit a sidebar drag (or a handle double-click reset) into config — the
  // live drag already wrote the CSS var, so this just persists + re-renders once.
  const onSidebarResize = useCallback(
    (w: number) => setCfg((c) => ({ ...c, sidebarWidth: clampSidebarWidth(w) })),
    [],
  );

  // Pinned state of the open note — drives which of Pin/Unpin the palette offers.
  // Memoized so the O(notes) lookup runs when the list or the active note
  // changes, not on every unrelated re-render (a toast, a settings tweak).
  const activePinned = useMemo(
    () =>
      s.status === "note" && s.activeId
        ? (notes.find((n) => n.id === s.activeId)?.pinned ?? false)
        : false,
    [notes, s.activeId, s.status],
  );
  // Whether the open note lives in a folder — gates the folder-scoped commands
  // (renameFolder/deleteFolder act on the active note's folder).
  const activeInFolder = s.status === "note" && !!s.activeId && noteDir(s.activeId) !== "";
  const searchableCommands = useMemo(
    () =>
      withChordOverrides(
        paletteCommands.filter(
          (c) =>
            (!c.needsNote || s.status === "note") &&
            (c.needsPinned === undefined || c.needsPinned === activePinned) &&
            (c.needsFolder === undefined || c.needsFolder === activeInFolder),
        ),
        cfg.chords,
      ),
    [cfg.chords, s.status, activePinned, activeInFolder],
  );

  const titleText = s.title;
  const notebookName = notebookPath ? folderName(notebookPath) : null;
  // The OS window title (Window menu, Mission Control, the taskbar): the open
  // note, then its notebook. Plain DOM in the browser/demo build.
  const windowTitle = s.title
    ? notebookName
      ? `${s.title} · ${notebookName}`
      : s.title
    : (notebookName ?? "Noteside");
  useEffect(() => {
    document.title = windowTitle;
    if (!isTauri()) return;
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().setTitle(windowTitle))
      .catch(() => {}); // cosmetic: a denied/failed call keeps the old title
  }, [windowTitle]);
  const showEditor = s.status !== "empty";
  const vimSuffix = cfg.vimMode ? "v" : "t";

  return (
    <div className="av-desktop">
      <div className="av-window">
        <div className="av-titlebar" data-tauri-drag-region>
          {!isTauri() && <TrafficLights onCloseNote={() => s.activeId && session.quit()} />}
          <button
            className="av-iconbtn av-navtoggle"
            onClick={toggleNav}
            title={tip("toggle sidebar", "nav", cfg.chords)}
            aria-label="toggle sidebar"
          >
            <IconLayoutSidebar size={15} aria-hidden="true" />
          </button>
          <button
            className="av-iconbtn"
            onClick={() => openFinder("all")}
            title={tip("search", "find", cfg.chords)}
            aria-label="search"
          >
            <IconSearch size={15} aria-hidden="true" />
          </button>
          <button
            className="av-iconbtn"
            onClick={() => setNotebookSwitcherOpen(true)}
            title={tip("switch notebook", "notebooks", cfg.chords)}
            aria-label="switch notebook"
          >
            <IconBooks size={15} aria-hidden="true" />
          </button>
          <button
            className="av-iconbtn"
            onClick={() => setCmdSearchOpen(true)}
            title={tip("commands", "commands", cfg.chords)}
            aria-label="commands"
          >
            <IconSquareChevronRight size={15} aria-hidden="true" />
          </button>
          {status === "ready" && (
            <button
              className="av-iconbtn"
              onClick={onNewNote}
              title={tip("new note", "new", cfg.chords)}
              aria-label="new note"
            >
              <IconPlus size={15} aria-hidden="true" />
            </button>
          )}
          {(!navOpen || status !== "ready") && (
            // The sidebar (with its Settings button) is collapsed or not rendered —
            // keep a pointer path to Settings alive up here.
            <button
              className="av-iconbtn"
              onClick={openSettings}
              title={tip("settings", "settings", cfg.chords)}
              aria-label="settings"
            >
              <IconAdjustmentsHorizontal size={15} aria-hidden="true" />
              {update?.kind === "available" && (
                <span className="av-update-dot" title="Update available" />
              )}
            </button>
          )}
          {!isTauri() && (
            <div className="av-title" data-tauri-drag-region>
              {titleText ? (
                <>
                  Noteside — {titleText}
                  {s.status === "note" && <span className="av-ext">.md</span>}
                </>
              ) : (
                "Noteside"
              )}
            </div>
          )}
        </div>

        <div className="av-body">
          {status === "ready" && (
            <Sidebar
              open={navOpen}
              rows={rows}
              activeId={s.activeId}
              tree={sidebarTree}
              onPick={openNote}
              onContext={openNoteMenu}
              onTogglePin={onTogglePin}
              onRename={requestRename}
              onToggleFolder={toggleFolder}
              onFolderContext={openFolderMenu}
              onDropNote={onDropNote}
              notebookName={notebookName}
              onSwitchNotebook={openNotebookSwitcher}
              onNew={onNewNote}
              onNewFolder={onNewFolder}
              onSettings={openSettings}
              chords={cfg.chords}
              updateAvailable={update?.kind === "available"}
              width={cfg.sidebarWidth}
              onResizeEnd={onSidebarResize}
            />
          )}
          <main className="av-main">
            {onboarding ? (
              <Onboarding onChoose={finishOnboarding} />
            ) : status === "boot" ? (
              <div className="av-empty">
                <div className="av-mark" role="img" aria-label="Noteside">
                  <BrandMark size={48} cursorClassName="cur" />
                </div>
              </div>
            ) : status === "no-notebook" ? (
              <NotebookPicker
                onPick={() => void pickNotebook()}
                onSwitcher={() => setNotebookSwitcherOpen(true)}
              />
            ) : showEditor ? (
              // Settings (chords/tabWidth/escMap) deliberately NOT in the key:
              // the editor reads them live through refs (a remount would lose
              // cursor + undo history and reseed from open-time text).
              <EditorBoundary>
                <Suspense fallback={null}>
                  <Editor
                    key={s.editorKey + ":" + vimSuffix}
                    notePath={s.activeId as string}
                    fileLabel={s.title ?? ""}
                    initialText={s.initialText}
                    savedText={s.savedText}
                    dirty={s.status === "note" ? s.dirty : undefined}
                    vimMode={cfg.vimMode}
                    tabWidth={cfg.tabWidth}
                    spellcheck={cfg.spellcheck}
                    chordOverrides={cfg.chords}
                    escMap={cfg.escMap}
                    gotoLine={s.gotoLine}
                    selectTitle={s.fresh}
                    notebookRoot={notebookPath ?? undefined}
                    refocusToken={refocus}
                    onChange={(text, dirty) => session.change(text, dirty)}
                    onSave={(text) => session.save(text)}
                    onQuit={() => session.quit()}
                    onCommand={onCommand}
                    onOpenUrl={onOpenUrl}
                    onNotify={(msg) => flash(msg, "error")}
                    onRegisterDispatch={(fn, alive) => {
                      if (alive) editorDispatchRef.current = fn;
                      else if (editorDispatchRef.current === fn) editorDispatchRef.current = null;
                    }}
                  />
                </Suspense>
              </EditorBoundary>
            ) : (
              <EmptyState
                hasClosed={!!s.lastNoteId}
                notebookEmpty={notes.length === 0}
                chords={cfg.chords}
                onReopen={() => session.reopenLast()}
                onNew={onNewNote}
                onFind={() => openFinder("all")}
                onCommands={() => setCmdSearchOpen(true)}
              />
            )}
            {toast && (
              <div
                className={"av-toast" + (toast.kind === "error" ? " is-error" : "")}
                title="dismiss"
                onClick={() => {
                  // selecting toast text (to copy an error) must not dismiss it
                  const sel = window.getSelection();
                  if (sel && !sel.isCollapsed) return;
                  if (toastTimer.current !== null) {
                    window.clearTimeout(toastTimer.current);
                    toastTimer.current = null;
                  }
                  setToast(null);
                }}
              >
                {toast.msg}
              </div>
            )}
            <div className="av-live" role="status" aria-live="polite">
              {toast?.kind === "info" ? toast.msg : ""}
            </div>
            <div className="av-live" role="alert">
              {toast?.kind === "error" ? toast.msg : ""}
            </div>
          </main>
        </div>

        {settingsOpen && (
          <SettingsPanel
            cfg={cfg}
            setCfg={setCfgPatch}
            update={update}
            onCheckUpdate={runUpdateCheck}
            install={install}
            onInstallUpdate={installAndRelaunch}
            onClose={closeSettings}
            onEditFile={openConfig}
            onShortcuts={() => openFromSettings(() => setCheatsheetOpen(true))}
            onPickTheme={(slot) => openFromSettings(() => setThemePickerOpen(slot ?? "theme"))}
          />
        )}
        {themePickerOpen && (
          <ThemePicker
            choice={themeChoice}
            prefersDark={osDark}
            slot={themePickerOpen === "theme" ? undefined : themePickerOpen}
            onCommit={(id) =>
              setCfgPatch(
                themePickerOpen === "light"
                  ? { lightTheme: id }
                  : themePickerOpen === "dark"
                    ? { darkTheme: id }
                    : { theme: id },
              )
            }
            onClose={closeThemePicker}
          />
        )}
        {notebookSwitcherOpen && (
          <NotebookSwitcher
            current={notebookPath}
            onSwitch={(p) => void switchNotebook(p)}
            onOpenFolder={() => void pickAndSwitchNotebook()}
            onCreate={(parent, name) => void createNotebook(parent, name)}
            onClose={closeNotebookSwitcher}
          />
        )}
        {finder && (
          <Finder initialMode={finder.mode} onClose={closeFinder} onOpen={openFromFinder} />
        )}
        {paletteOpen && (
          <CommandPalette
            // Derived from the command table only while open (single source).
            actions={leaderCommands.map((c) => ({
              key: c.leader as string,
              label: c.title,
              hint: c.paletteHint,
              danger: c.danger,
              run: () => runPaletteCommand(c),
            }))}
            onClose={closePalette}
          />
        )}
        {cmdSearchOpen && (
          <CommandSearch
            commands={searchableCommands}
            onRun={runPaletteCommand}
            onClose={closeCmdSearch}
          />
        )}
        {cheatsheetOpen && (
          <Cheatsheet
            commands={cheatsheetCommands}
            overrides={cfg.chords}
            onSetOverrides={(chords) => setCfgPatch({ chords })}
            onClose={closeCheatsheet}
            vimMode={cfg.vimMode}
          />
        )}
        {noteMenu && (
          <ContextMenu
            x={noteMenu.x}
            y={noteMenu.y}
            onClose={closeNoteMenu}
            items={[
              { label: "Open", run: () => openNote(noteMenu.id) },
              {
                label: noteMenu.pinned ? "Unpin" : "Pin",
                run: () => void setNotePinned(noteMenu.id, !noteMenu.pinned),
              },
              { label: "Duplicate", run: () => void duplicateNote(noteMenu.id) },
              {
                label: "Move to folder…",
                run: () => requestMove(noteMenu.id, noteMenu.title),
              },
              { label: "Rename…", run: () => requestRename(noteMenu.id, noteMenu.title) },
              "sep",
              {
                label: `Move to ${TRASH}`,
                danger: true,
                run: () => requestDelete(noteMenu.id, noteMenu.title),
              },
            ]}
          />
        )}
        {/* Lighter than the old permanent-delete confirm (the trash can undo
            it), but still a confirm: a slip must not move a file. */}
        {pendingDelete && (
          <ConfirmDialog
            title={`Move “${pendingDelete.title}” to ${TRASH}?`}
            message={`You can restore it from the ${TRASH}.`}
            confirmLabel={`Move to ${TRASH}`}
            primary
            onConfirm={() => {
              const { id } = pendingDelete;
              setPendingDelete(null);
              setRefocus((r) => r + 1);
              void deleteNoteById(id);
            }}
            onCancel={() => {
              setPendingDelete(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {pendingRename && (
          <PromptDialog
            title="Rename note"
            initialValue={pendingRename.title}
            placeholder="Note title"
            confirmLabel="Rename"
            onConfirm={(value) => {
              const { id } = pendingRename;
              setPendingRename(null);
              setRefocus((r) => r + 1);
              void renameNote(id, value);
            }}
            onCancel={() => {
              setPendingRename(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {pendingMove && (
          <MovePicker
            title={pendingMove.title}
            currentDir={noteDir(pendingMove.id)}
            dirs={dirs}
            onMove={(dir) => {
              const { id } = pendingMove;
              setPendingMove(null);
              setRefocus((r) => r + 1);
              void moveNote(id, dir);
            }}
            onCreateFolder={onCreateFolder}
            onClose={() => {
              setPendingMove(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {pendingDrop?.kind === "move" && (
          <ConfirmDialog
            title={`Move “${pendingDrop.title}” to ${pendingDrop.dir || "the notebook root"}?`}
            confirmLabel="Move"
            primary
            onConfirm={() => {
              const { id, dir } = pendingDrop;
              setPendingDrop(null);
              setRefocus((r) => r + 1);
              void moveNote(id, dir);
            }}
            onCancel={() => {
              setPendingDrop(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {pendingDrop?.kind === "group" && (
          <PromptDialog
            title="New folder"
            message={`“${pendingDrop.title}” and “${pendingDrop.targetTitle}” move into it${
              noteDir(pendingDrop.targetId) ? `, inside ${noteDir(pendingDrop.targetId)}` : ""
            }.`}
            initialValue=""
            placeholder="Folder name"
            confirmLabel="Create & move"
            onConfirm={(value) => {
              const { id, targetId } = pendingDrop;
              setPendingDrop(null);
              setRefocus((r) => r + 1);
              if (!value.split("/").some((seg) => seg.trim())) {
                flash("folder name is empty", "error");
                return;
              }
              // The new folder lives beside the TARGET note (iOS-style: the
              // note you dropped onto "becomes" a folder in place).
              const parent = noteDir(targetId);
              void groupNotes([id, targetId], parent ? `${parent}/${value}` : value);
            }}
            onCancel={() => {
              setPendingDrop(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {folderMenu && (
          <ContextMenu
            x={folderMenu.x}
            y={folderMenu.y}
            onClose={closeFolderMenu}
            items={[
              { label: "New note here", run: () => void createNoteIn(folderMenu.dir) },
              {
                label: "New subfolder…",
                run: () => setPendingNewFolder({ parent: folderMenu.dir }),
              },
              {
                label: "Rename folder…",
                run: () => setPendingFolderRename({ dir: folderMenu.dir }),
              },
              "sep",
              { label: "Collapse all", run: collapseAll },
              { label: "Expand all", run: expandAll },
              "sep",
              {
                label: `Move folder to ${TRASH}`,
                danger: true,
                run: () => requestFolderDelete(folderMenu.dir),
              },
            ]}
          />
        )}
        {pendingNewFolder && (
          <PromptDialog
            title={
              pendingNewFolder.parent ? `New folder in ${pendingNewFolder.parent}` : "New folder"
            }
            initialValue=""
            placeholder="Folder name (a/b nests)"
            confirmLabel="Create"
            onConfirm={(value) => {
              const { parent } = pendingNewFolder;
              setPendingNewFolder(null);
              setRefocus((r) => r + 1);
              // A name made only of separators would sanitize down to the
              // parent and report "created" for a folder that already existed.
              if (!value.split("/").some((seg) => seg.trim())) {
                flash("folder name is empty", "error");
                return;
              }
              void createFolder(parent ? `${parent}/${value}` : value).then((rel) => {
                if (rel !== null) flash(`folder ${rel} created`);
              });
            }}
            onCancel={() => {
              setPendingNewFolder(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {pendingFolderRename && (
          <PromptDialog
            title={`Rename folder ${pendingFolderRename.dir}`}
            initialValue={pendingFolderRename.dir.split("/").pop() ?? ""}
            placeholder="Folder name"
            confirmLabel="Rename"
            onConfirm={(value) => {
              const { dir } = pendingFolderRename;
              setPendingFolderRename(null);
              setRefocus((r) => r + 1);
              void renameFolder(dir, value);
            }}
            onCancel={() => {
              setPendingFolderRename(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {pendingFolderDelete && (
          <ConfirmDialog
            title={`Move folder “${pendingFolderDelete.dir}” to ${TRASH}?`}
            message={
              folderDeleteSummary(pendingFolderDelete.contents)
                ? `The folder and the ${folderDeleteSummary(
                    pendingFolderDelete.contents,
                  )} inside it go to the ${TRASH}. You can restore them from there.`
                : `The folder is empty. You can restore it from the ${TRASH}.`
            }
            confirmLabel={`Move to ${TRASH}`}
            primary
            onConfirm={() => {
              const { dir } = pendingFolderDelete;
              setPendingFolderDelete(null);
              setRefocus((r) => r + 1);
              void deleteFolder(dir);
            }}
            onCancel={() => {
              setPendingFolderDelete(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
        {/* The trash refused the item and nothing was removed. Deleting for
            good is offered, never done on its own. */}
        {pendingPermanent && (
          <ConfirmDialog
            title={
              pendingPermanent.kind === "note"
                ? `Couldn't move “${pendingPermanent.title}” to ${TRASH}`
                : `Couldn't move folder “${pendingPermanent.dir}” to ${TRASH}`
            }
            message={`The system couldn't move it to the ${TRASH}, so nothing was removed. Delete ${
              pendingPermanent.kind === "note" ? "the note" : "the folder and everything in it"
            } permanently instead? You can't undo this.`}
            confirmLabel="Delete permanently"
            danger
            onConfirm={() => {
              const p = pendingPermanent;
              setPendingPermanent(null);
              setRefocus((r) => r + 1);
              if (p.kind === "note") void deleteNoteById(p.id, true);
              else void deleteFolder(p.dir, true);
            }}
            onCancel={() => {
              setPendingPermanent(null);
              setRefocus((r) => r + 1);
            }}
          />
        )}
      </div>
    </div>
  );
}
