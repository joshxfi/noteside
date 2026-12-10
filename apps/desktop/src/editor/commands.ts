// commands.ts — the single source of truth for every invocable command. Vim
// ex-commands, the <Space> leader (which-key) palette, the always-on Mod- chord
// keymap, the searchable command palette, the cheatsheet, and button tooltips are
// all DERIVED from this table, so they cannot drift. Adding a command (or rebinding
// one) is a one-line edit here.
//
// Pure + framework-free: node-testable, and the chord matcher (eventChord +
// normChord) is reused by the editor's chord layer, the plain-text buffer, and
// the document-level fallback for the no-note-open state.
import { isSafeChord } from "../shortcut";
import { TRASH } from "../trash-name";

export { isSafeChord } from "../shortcut";

/** Canonical app-level command vocabulary. The type derives from this runtime
 * list, so coverage tests cannot silently maintain a stale hand-written mirror. */
export const APP_COMMANDS = [
  "find",
  "grep",
  "notebooks",
  "nav",
  "focusSidebar",
  "settings",
  "theme",
  "config",
  "new",
  "delete",
  "duplicate",
  "reveal",
  "rename",
  "pin",
  "unpin",
  "move",
  "newFolder",
  "renameFolder",
  "deleteFolder",
  "toggleFolder",
  "collapseAll",
  "expandAll",
  "palette",
  "commands",
  "reopen",
  "nextNote",
  "prevNote",
  "fontUp",
  "fontDown",
  "fontReset",
  "uiUp",
  "uiDown",
  "uiReset",
  "cheatsheet",
] as const;
export type AppCommand = (typeof APP_COMMANDS)[number];

/** Formatting actions, run through the editor's chain by editor/format.ts. */
export const FORMAT_ACTIONS = [
  "bold",
  "italic",
  "strike",
  "code",
  "heading1",
  "heading2",
  "heading3",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "codeBlock",
] as const;
export type FormatAction = (typeof FORMAT_ACTIONS)[number];

/** Editor-scoped actions that need live editor state (not plain AppCommands). */
export type EditorAction =
  | FormatAction
  | "save"
  | "quit"
  | "saveQuit"
  | "follow"
  | "toggleTask"
  | "moveBlockUp"
  | "moveBlockDown"
  | "search"
  | "searchNext"
  | "searchPrev"
  | "replace"
  | "tableAddRow"
  | "tableAddRowBefore"
  | "tableDelRow"
  | "tableAddCol"
  | "tableAddColBefore"
  | "tableDelCol"
  | "tableDelete"
  | "editMath"
  | "setCodeLanguage"
  | "editLink"
  | "turnInto"
  | "duplicateBlock"
  | "deleteBlock"
  | "focusToolbar";

export interface Command {
  id: string;
  title: string;
  group: "Find" | "Note" | "Format" | "View" | "Settings" | "Help";
  /** Chord string (CM6-style syntax), the canonical form rendered (via chordLabel)
   *  and matched (via eventChord/normChord). */
  chord?: string;
  /** Vim ex-command names (`:find`, `:files`, …). */
  ex?: string[];
  /** Which-key leader key (after `<Space>`). */
  leader?: string;
  /** Dispatched through the app command handler. */
  command?: AppCommand;
  /** Dispatched through the editor handler (needs live editor state). */
  editor?: EditorAction;
  /** Ask for confirmation before running (destructive). */
  danger?: boolean;
  /** Requires an open note. */
  needsNote?: boolean;
  /** Only offer when the open note's pinned state matches (pin vs unpin). */
  needsPinned?: boolean;
  /** Only offer when the open note lives in a folder (the command acts on the
   *  active note's folder — empty folders are managed via their header). */
  needsFolder?: boolean;
  /** Optional hint shown next to the label in the which-key leader palette. */
  paletteHint?: string;
  /** Show in the searchable command palette (default true). */
  inPalette?: boolean;
  /** Show in the cheatsheet (default true). */
  inCheatsheet?: boolean;
}

// Chords deliberately avoid CM defaultKeymap collisions (active in non-vim mode):
// Mod-Shift-k = deleteLine, Mod-Enter = insertBlankLine; and the native
// Mod-z/a/c/v/x/Backspace. (Mod-f IS bound — to in-note search, the non-vim
// equivalent of vim's `/`.) Shifted punctuation (Mod-Shift-,) is avoided:
// event.key reports Shift+"," as "<", and the base-key fallback
// (baseKeyChord) covers letters and digits only — so `config` has no chord.
// Shifted DIGITS are fine: Mod-Shift-8 arrives as "*" and matches through it.
export const COMMANDS: Command[] = [
  // ── Find ──────────────────────────────────────────────────────────
  {
    id: "find",
    title: "Find files & content",
    group: "Find",
    chord: "Mod-p",
    ex: ["find", "files"],
    leader: "f",
    command: "find",
    paletteHint: "files + content",
  },
  {
    id: "grep",
    title: "Search note contents",
    group: "Find",
    chord: "Mod-Shift-f",
    ex: ["grep"],
    leader: "g",
    command: "grep",
  },
  {
    id: "search",
    title: "Find in note",
    group: "Find",
    chord: "Mod-f",
    editor: "search",
    needsNote: true,
  },
  {
    id: "searchNext",
    title: "Next match",
    group: "Find",
    chord: "F3",
    editor: "searchNext",
    needsNote: true,
    inPalette: false,
  },
  {
    id: "searchPrev",
    title: "Previous match",
    group: "Find",
    chord: "Shift-F3",
    editor: "searchPrev",
    needsNote: true,
    inPalette: false,
  },
  // Mod-h, the usual chord, hides the app on macOS. `:s` stays out of the vim
  // subset; `:replace` opens the same bar.
  {
    id: "replace",
    title: "Find and replace",
    group: "Find",
    chord: "Mod-Alt-f",
    ex: ["replace"],
    editor: "replace",
    needsNote: true,
  },
  {
    id: "commands",
    title: "Command palette",
    group: "Find",
    chord: "Mod-Shift-p",
    ex: ["commands"],
    command: "commands",
    inPalette: false,
  },
  // The which-key leader menu. <Space> opens it in vim normal mode; Mod-l is the
  // non-vim (and insert-mode) path — rebindable like any chord. It's a different
  // surface from the searchable palette, so listing it there is not recursion.
  {
    id: "palette",
    title: "Leader menu",
    group: "Find",
    chord: "Mod-l",
    ex: ["palette"],
    command: "palette",
  },
  {
    id: "notebooks",
    title: "Switch notebook",
    group: "Find",
    chord: "Mod-o",
    ex: ["notebook", "notebooks", "nb"],
    leader: "o",
    command: "notebooks",
    paletteHint: "folders",
  },
  // ── Note ──────────────────────────────────────────────────────────
  {
    id: "new",
    title: "New note",
    group: "Note",
    chord: "Mod-n",
    ex: ["new"],
    leader: "n",
    command: "new",
  },
  {
    id: "duplicate",
    title: "Duplicate note",
    group: "Note",
    ex: ["duplicate", "dup"],
    command: "duplicate",
    needsNote: true,
    paletteHint: ":dup",
  },
  {
    id: "rename",
    title: "Rename note",
    group: "Note",
    ex: ["rename"],
    command: "rename",
    needsNote: true,
    paletteHint: ":rename",
  },
  // Two commands, not one toggle with two ex-names: `:unpin` sharing a toggling
  // handler would PIN an already-unpinned note. Each states what it does, and
  // `needsPinned` keeps the palette showing only the one that applies.
  {
    id: "pin",
    title: "Pin note",
    group: "Note",
    ex: ["pin"],
    command: "pin",
    needsNote: true,
    needsPinned: false,
    paletteHint: "sorts to the top",
  },
  {
    id: "unpin",
    title: "Unpin note",
    group: "Note",
    ex: ["unpin"],
    command: "unpin",
    needsNote: true,
    needsPinned: true,
  },
  {
    id: "reveal",
    title: "Reveal in file manager",
    group: "Note",
    ex: ["reveal"],
    command: "reveal",
    needsNote: true,
    paletteHint: ":reveal",
  },
  // ── folders: organize notes into real subdirectories of the notebook ──
  {
    id: "move",
    title: "Move to folder…",
    group: "Note",
    ex: ["move", "mv"],
    leader: "m",
    command: "move",
    needsNote: true,
    paletteHint: ":mv",
  },
  {
    id: "newFolder",
    title: "New folder…",
    group: "Note",
    ex: ["mkdir", "folder"],
    command: "newFolder",
    paletteHint: ":mkdir",
  },
  // These act on the ACTIVE note's folder (the keyboard path); a folder
  // header's context menu + click cover every folder, empties included.
  {
    id: "toggleFolder",
    title: "Collapse / expand folder",
    group: "Note",
    ex: ["fold", "collapse"],
    command: "toggleFolder",
    needsNote: true,
    needsFolder: true,
  },
  // Whole-sidebar folds (folders sit above the loose notes, so with many of
  // them open the root notes are a long scroll away — fold everything, then
  // open the one you want). Pointer path: the folder header's menu.
  {
    id: "collapseAll",
    title: "Collapse all folders",
    group: "Note",
    ex: ["foldall"],
    command: "collapseAll",
    paletteHint: ":foldall",
  },
  {
    id: "expandAll",
    title: "Expand all folders",
    group: "Note",
    ex: ["unfoldall", "expandall"],
    command: "expandAll",
    paletteHint: ":unfoldall",
  },
  {
    id: "renameFolder",
    title: "Rename folder…",
    group: "Note",
    ex: ["renamefolder"],
    command: "renameFolder",
    needsNote: true,
    needsFolder: true,
  },
  // Deletes move to the OS trash (Recycle Bin on Windows), so the titles say
  // where the item goes. The `delete` ex names keep the old word findable in
  // the palette, which matches titles and ex names only.
  {
    id: "deleteFolder",
    title: `Move folder to ${TRASH}`,
    group: "Note",
    ex: ["rmdir", "deletefolder"],
    command: "deleteFolder",
    needsNote: true,
    needsFolder: true,
    danger: true,
  },
  {
    id: "save",
    title: "Save note",
    group: "Note",
    chord: "Mod-s",
    ex: ["write", "w"],
    editor: "save",
    needsNote: true,
    inPalette: false,
  },
  {
    id: "saveQuit",
    title: "Save & close note",
    group: "Note",
    ex: ["wq", "xit", "x"],
    editor: "saveQuit",
    needsNote: true,
    inPalette: false,
    inCheatsheet: false,
  },
  {
    id: "quit",
    title: "Close note",
    group: "Note",
    chord: "Mod-w",
    ex: ["quit", "q"],
    leader: "q",
    editor: "quit",
    needsNote: true,
    paletteHint: ":q",
  },
  {
    id: "reopen",
    title: "Reopen closed note",
    group: "Note",
    chord: "Mod-Shift-t",
    ex: ["reopen"],
    command: "reopen",
    paletteHint: "last closed",
  },
  {
    id: "delete",
    title: `Move note to ${TRASH}`,
    group: "Note",
    ex: ["rm", "trash", "delete"],
    leader: "d",
    command: "delete",
    danger: true,
    needsNote: true,
  },
  {
    id: "follow",
    title: "Open URL under cursor",
    group: "Note",
    chord: "Alt-Enter",
    ex: ["follow"],
    editor: "follow",
    needsNote: true,
    inPalette: false,
  },
  // No default chord: Mod-Enter, the usual one, is the hard break and the
  // code block exit, and the chord layer would take it everywhere. Pointer
  // path: the checkbox itself.
  {
    id: "toggleTask",
    title: "Toggle task",
    group: "Note",
    ex: ["task"],
    editor: "toggleTask",
    needsNote: true,
    paletteHint: ":task",
  },
  // Notion's chords. They take over the native Mod-Shift-Up/Down, which
  // extends the selection to the document start or end on macOS (paragraph
  // start or end elsewhere). Pointer path: the drag grip.
  {
    id: "moveBlockUp",
    title: "Move block up",
    group: "Note",
    chord: "Mod-Shift-ArrowUp",
    ex: ["moveup"],
    editor: "moveBlockUp",
    needsNote: true,
  },
  {
    id: "moveBlockDown",
    title: "Move block down",
    group: "Note",
    chord: "Mod-Shift-ArrowDown",
    ex: ["movedown"],
    editor: "moveBlockDown",
    needsNote: true,
  },
  // The grip's block menu runs these and the two moves above. No default
  // chords. They act on the same unit as the moves: a list item, a table
  // row, else the top-level block.
  {
    id: "duplicateBlock",
    title: "Duplicate block",
    group: "Note",
    ex: ["dupblock"],
    editor: "duplicateBlock",
    needsNote: true,
  },
  {
    id: "deleteBlock",
    title: "Delete block",
    group: "Note",
    ex: ["delblock"],
    editor: "deleteBlock",
    needsNote: true,
  },
  // Table structure ops. Palette-listed (the palette can run editor actions
  // through editor/handlers.ts) and ex-named; the pointer path is the floating
  // toolbar on the active table (editor/table-toolbar.ts) — a thin dispatcher
  // onto these same commands. Running one outside a table flashes an error.
  {
    id: "tableAddRow",
    title: "Table: add row below",
    group: "Note",
    ex: ["addrow"],
    editor: "tableAddRow",
    needsNote: true,
    paletteHint: ":addrow",
  },
  {
    id: "tableAddRowBefore",
    title: "Table: add row above",
    group: "Note",
    ex: ["addrowabove"],
    editor: "tableAddRowBefore",
    needsNote: true,
  },
  {
    id: "tableDelRow",
    title: "Table: delete row",
    group: "Note",
    ex: ["delrow"],
    editor: "tableDelRow",
    needsNote: true,
  },
  {
    id: "tableAddCol",
    title: "Table: add column right",
    group: "Note",
    ex: ["addcol"],
    editor: "tableAddCol",
    needsNote: true,
    paletteHint: ":addcol",
  },
  {
    id: "tableAddColBefore",
    title: "Table: add column left",
    group: "Note",
    ex: ["addcolleft"],
    editor: "tableAddColBefore",
    needsNote: true,
  },
  {
    id: "tableDelCol",
    title: "Table: delete column",
    group: "Note",
    ex: ["delcol"],
    editor: "tableDelCol",
    needsNote: true,
  },
  {
    id: "tableDelete",
    title: "Table: delete table",
    group: "Note",
    ex: ["deltable"],
    editor: "tableDelete",
    needsNote: true,
  },
  // Math and code blocks. No default chords. The pointer paths are a click
  // on the rendered math (editor/math-editor.ts) and the code block's
  // language label (editor/code-block.ts).
  {
    id: "editMath",
    title: "Edit math",
    group: "Note",
    ex: ["math"],
    editor: "editMath",
    needsNote: true,
    paletteHint: ":math",
  },
  {
    id: "setCodeLanguage",
    title: "Code block: set language…",
    group: "Note",
    ex: ["lang"],
    editor: "setCodeLanguage",
    needsNote: true,
    paletteHint: ":lang",
  },
  {
    id: "nextNote",
    title: "Next note",
    group: "Note",
    chord: "Mod-j",
    command: "nextNote",
  },
  {
    id: "prevNote",
    title: "Previous note",
    group: "Note",
    chord: "Mod-k",
    command: "prevNote",
  },
  // ── Format ────────────────────────────────────────────────────────
  // The chords are the ones Tiptap binds for these actions; the table owns
  // them now (editor/format.ts shields the stock bindings), so they show in
  // the shortcuts sheet and rebind like any other. Pointer path: the palette.
  // Bold has no chord: Tiptap's Mod-b is the sidebar toggle here.
  {
    id: "bold",
    title: "Bold",
    group: "Format",
    ex: ["bold"],
    editor: "bold",
    needsNote: true,
  },
  {
    id: "italic",
    title: "Italic",
    group: "Format",
    chord: "Mod-i",
    ex: ["italic"],
    editor: "italic",
    needsNote: true,
  },
  {
    id: "strike",
    title: "Strikethrough",
    group: "Format",
    chord: "Mod-Shift-s",
    ex: ["strike"],
    editor: "strike",
    needsNote: true,
  },
  {
    id: "code",
    title: "Inline code",
    group: "Format",
    chord: "Mod-e",
    ex: ["code"],
    editor: "code",
    needsNote: true,
  },
  {
    id: "heading1",
    title: "Heading 1",
    group: "Format",
    chord: "Mod-Alt-1",
    ex: ["h1"],
    editor: "heading1",
    needsNote: true,
  },
  {
    id: "heading2",
    title: "Heading 2",
    group: "Format",
    chord: "Mod-Alt-2",
    ex: ["h2"],
    editor: "heading2",
    needsNote: true,
  },
  {
    id: "heading3",
    title: "Heading 3",
    group: "Format",
    chord: "Mod-Alt-3",
    ex: ["h3"],
    editor: "heading3",
    needsNote: true,
  },
  {
    id: "bulletList",
    title: "Bulleted list",
    group: "Format",
    chord: "Mod-Shift-8",
    ex: ["bullets", "ul"],
    editor: "bulletList",
    needsNote: true,
  },
  {
    id: "orderedList",
    title: "Numbered list",
    group: "Format",
    chord: "Mod-Shift-7",
    ex: ["numbered", "ol"],
    editor: "orderedList",
    needsNote: true,
  },
  {
    id: "taskList",
    title: "Task list",
    group: "Format",
    chord: "Mod-Shift-9",
    ex: ["tasklist"],
    editor: "taskList",
    needsNote: true,
  },
  {
    id: "blockquote",
    title: "Quote",
    group: "Format",
    chord: "Mod-Shift-b",
    ex: ["quote"],
    editor: "blockquote",
    needsNote: true,
  },
  {
    id: "codeBlock",
    title: "Code block",
    group: "Format",
    chord: "Mod-Alt-c",
    ex: ["codeblock"],
    editor: "codeBlock",
    needsNote: true,
  },
  // No default chord: Mod-k, the usual one, is prevNote. Pointer path: the
  // command palette (its titlebar button); the popover is the editing UI.
  {
    id: "editLink",
    title: "Edit link…",
    group: "Format",
    ex: ["link"],
    editor: "editLink",
    needsNote: true,
    paletteHint: ":link",
  },
  // Pointer paths: the selection toolbar's block-type button and the grip's
  // block menu. No default chord.
  {
    id: "turnInto",
    title: "Turn into…",
    group: "Format",
    ex: ["turn"],
    editor: "turnInto",
    needsNote: true,
    paletteHint: ":turn",
  },
  // Alt-F10 is the ARIA convention for reaching a toolbar from the text.
  // The toolbar itself is the pointer path. Run from the palette, focus
  // would come back to the text first, so it stays out of the palette.
  {
    id: "focusToolbar",
    title: "Focus formatting toolbar",
    group: "Format",
    chord: "Alt-F10",
    editor: "focusToolbar",
    needsNote: true,
    inPalette: false,
  },
  // ── View ──────────────────────────────────────────────────────────
  {
    id: "nav",
    title: "Toggle sidebar",
    group: "View",
    chord: "Mod-b",
    ex: ["nav"],
    leader: "b",
    command: "nav",
  },
  // The keyboard way into the note list: arrows move, Enter opens, F2
  // renames, Delete moves to the trash, Esc returns to the editor.
  // Mod-Shift-e is VS Code's explorer chord. Pointer path: the list itself.
  {
    id: "focusSidebar",
    title: "Focus the sidebar",
    group: "View",
    chord: "Mod-Shift-e",
    ex: ["sidebar"],
    command: "focusSidebar",
  },
  // Font/scale zoom follows the writing-app convention (iA Writer, Bear):
  // Mod± zooms the editor text; Mod-Shift± zooms the UI chrome. `=` is the
  // canonical key (the `+` glyph is Shift-`=`; eventChord folds `+` back to
  // `=` so both physical gestures land here).
  {
    id: "fontUp",
    title: "Editor font larger",
    group: "View",
    chord: "Mod-=",
    command: "fontUp",
  },
  {
    id: "fontDown",
    title: "Editor font smaller",
    group: "View",
    chord: "Mod--",
    command: "fontDown",
  },
  {
    id: "fontReset",
    title: "Editor font reset",
    group: "View",
    chord: "Mod-0",
    command: "fontReset",
  },
  {
    id: "uiUp",
    title: "Interface larger",
    group: "View",
    chord: "Mod-Shift-=",
    command: "uiUp",
  },
  {
    id: "uiDown",
    title: "Interface smaller",
    group: "View",
    chord: "Mod-Shift--",
    command: "uiDown",
  },
  // No default chord: Shift+0 types ")" on most layouts (the same trap the
  // header comment describes), so reset-to-100% is palette-run or `bind`-able.
  {
    id: "uiReset",
    title: "Interface size reset",
    group: "View",
    command: "uiReset",
  },
  // ── Settings / Help ───────────────────────────────────────────────
  {
    id: "settings",
    title: "Settings",
    group: "Settings",
    chord: "Mod-,",
    ex: ["settings", "prefs"],
    leader: ",",
    command: "settings",
  },
  {
    id: "theme",
    title: "Change theme",
    group: "Settings",
    ex: ["theme", "colorscheme", "colo"],
    leader: "t",
    command: "theme",
    paletteHint: "colors",
  },
  {
    id: "config",
    title: "Edit ~/.notesiderc",
    group: "Settings",
    ex: ["config"],
    leader: "c",
    command: "config",
  },
  {
    id: "cheatsheet",
    title: "Keyboard shortcuts",
    group: "Help",
    chord: "Mod-/",
    ex: ["help"],
    command: "cheatsheet",
  },
];

export const COMMAND_BY_ID: Record<string, Command> = Object.fromEntries(
  COMMANDS.map((c) => [c.id, c]),
);

// ── chord normalization (shared by the CM keymap and the doc-level matcher) ──
const MAC = typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.platform || "");
const MOD_ORDER = ["Mod", "Alt", "Shift"];

// Split on "-" except a trailing one, so the "-" KEY itself parses ("Mod--" →
// ["Mod", "-"]) — the same rule CM6's keymap uses.
const CHORD_SPLIT = /-(?!$)/;

// Case-insensitive (CM's own modifier parse is /i): a hand-written lowercase
// `bind ctrl-p …` must normalize identically to `Ctrl-p` — a modifier dropped
// here would register the chord as a BARE key in the document-level map,
// hijacking plain typing in the no-note state.
const MOD_NAMES: Record<string, string> = {
  mod: "Mod",
  cmd: "Mod",
  meta: "Mod",
  ctrl: "Mod",
  control: "Mod",
  alt: "Alt",
  shift: "Shift",
};

function normChord(chord: string): string {
  const parts = chord.split(CHORD_SPLIT);
  const key = parts.pop() as string;
  const mods = new Set(parts.map((m) => MOD_NAMES[m.toLowerCase()] ?? m));
  const ordered = MOD_ORDER.filter((m) => mods.has(m));
  return [...ordered, key.length === 1 ? key.toLowerCase() : key].join("-");
}

// event.key reports the SHIFTED glyph for punctuation; fold the pairs our
// chords use back to their base key so "Mod-Shift-=" is matchable and a
// browser-style Cmd-"+" (layouts with a real + key) still means zoom-in.
const SHIFT_BASE: Record<string, string> = { "+": "=", _: "-" };

/** Normalize a keyboard event into the same chord form as the table (for matching). */
export function eventChord(e: {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
}): string {
  const mods: string[] = [];
  if (e.metaKey || e.ctrlKey) mods.push("Mod");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  const ordered = MOD_ORDER.filter((m) => mods.includes(m));
  const raw = SHIFT_BASE[e.key] ?? e.key;
  const key = raw.length === 1 ? raw.toLowerCase() : raw;
  return [...ordered, key].join("-");
}

type KeyEventLike = {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
  keyCode?: number;
};

/** The chord an event spells by its BASE key, for when `key` is a shifted or
 *  Option-composed glyph: Mod-Shift-8 arrives as key "*", and macOS
 *  Cmd-Option-1 as "¡", Cmd-Option-c as "ç". ProseMirror's keymap falls back
 *  the same way, through `keyCode` (which follows the layout's letters, so a
 *  Dvorak key is read as what it types, unlike the physical `code`). Letters
 *  and digits only, with Mod or Alt held. Off macOS, Ctrl+Alt is AltGr, which
 *  types characters (AZERTY AltGr-3 is "#"), so it is never re-read; the
 *  ProseMirror keymap draws the same line. Null when there is nothing else
 *  to try. */
export function baseKeyChord(e: KeyEventLike, mac: boolean = MAC): string | null {
  if (!(e.metaKey || e.ctrlKey || e.altKey) || e.key.length !== 1) return null;
  if (!mac && e.ctrlKey && e.altKey) return null;
  const code = e.keyCode ?? 0;
  let base: string;
  if (code >= 48 && code <= 57) base = String.fromCharCode(code);
  else if (code >= 65 && code <= 90) base = String.fromCharCode(code + 32);
  else return null;
  const chord = eventChord({ ...e, key: base });
  return chord === eventChord(e) ? null : chord;
}

/** The command a key event triggers in `map`: by the event's key, else by its
 *  base key (baseKeyChord). On macOS a Ctrl chord without Cmd never reaches a
 *  Format command: Ctrl-E, Ctrl-I and friends are the system's text-editing
 *  keys there (end of line, …), and Tiptap's own format keymaps read Mod as Cmd
 *  only. */
export function commandForEvent(
  map: Map<string, Command>,
  e: KeyEventLike,
  mac: boolean = MAC,
): Command | undefined {
  const base = baseKeyChord(e, mac);
  const cmd = map.get(eventChord(e)) ?? (base ? map.get(base) : undefined);
  if (cmd && mac && e.ctrlKey && !e.metaKey && cmd.group === "Format") return undefined;
  return cmd;
}

/** Human-readable chord, platform-aware (⌘⇧F on macOS, Ctrl+Shift+F elsewhere).
 *  `mac` is injectable so the label is deterministic to test on either platform. */
export function chordLabel(chord: string, mac: boolean = MAC): string {
  const parts = chord.split(CHORD_SPLIT).map((p) => {
    if (p === "Mod") return mac ? "⌘" : "Ctrl";
    if (p === "Shift") return mac ? "⇧" : "Shift";
    if (p === "Alt") return mac ? "⌥" : "Alt";
    if (p === ",") return ",";
    if (p === "/") return "/";
    if (p === "ArrowUp") return "↑";
    if (p === "ArrowDown") return "↓";
    return p.length === 1 ? p.toUpperCase() : p;
  });
  return parts.join(mac ? "" : "+");
}

/** User chord overrides from `~/.notesiderc` `bind` lines: command id → chord ("" = unbound). */
export type ChordOverrides = Record<string, string>;

/** A command's effective chord, applying any user override ("" means unbound). */
export function effectiveChord(c: Command, overrides?: ChordOverrides): string | undefined {
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, c.id)) {
    return overrides[c.id] || undefined;
  }
  return c.chord;
}

/** Copy of `commands` with each chord resolved against overrides (for display). */
export function withChordOverrides(commands: Command[], overrides?: ChordOverrides): Command[] {
  if (!overrides) return commands;
  return commands.map((c) => ({ ...c, chord: effectiveChord(c, overrides) }));
}

/** The command whose EFFECTIVE chord equals `chord` (excluding `exceptId`), or undefined.
 *  The in-app keymap editor uses this to catch a clash before committing a rebind —
 *  it checks against effective chords (defaults + overrides), not just table defaults. */
export function chordConflict(
  overrides: ChordOverrides | undefined,
  chord: string,
  exceptId: string,
  commands: Command[] = COMMANDS,
): Command | undefined {
  if (!chord) return undefined;
  return commands.find((c) => c.id !== exceptId && effectiveChord(c, overrides) === chord);
}

/** Chord → command lookup for the EDITOR scope: unlike the global map it also
 *  includes editor-action commands (save/search/follow/…), which need live
 *  editor state to run. Matched against `eventChord(e)` — whose SHIFT_BASE fold
 *  already lands shifted punctuation ("+"/"_") on the base key, on every
 *  platform (the old CM keymap needed per-glyph aliases for this). */
export function makeEditorChordMap(overrides?: ChordOverrides): Map<string, Command> {
  return new Map(
    COMMANDS.map((c) => ({ c, chord: effectiveChord(c, overrides) }))
      .filter((x) => x.chord && isSafeChord(x.chord))
      .map(({ c, chord }) => [normChord(chord as string), c]),
  );
}
const DEFAULT_EDITOR_MAP = makeEditorChordMap();

// Identity-keyed cache, same reasoning as globalChordMap below: cfg.chords is
// replaced (never mutated) on a rebind, so the editor's keydown handler reuses
// the map instead of rebuilding it per keystroke.
let cachedEditorOverrides: ChordOverrides | undefined;
let cachedEditorMap: Map<string, Command> = DEFAULT_EDITOR_MAP;

/** `makeEditorChordMap`, memoized on the overrides object identity. */
export function editorChordMap(overrides?: ChordOverrides): Map<string, Command> {
  if (!overrides) return DEFAULT_EDITOR_MAP;
  if (overrides !== cachedEditorOverrides) {
    cachedEditorOverrides = overrides;
    cachedEditorMap = makeEditorChordMap(overrides);
  }
  return cachedEditorMap;
}

/** Chord → command lookup for the document-level fallback. Only command-kind
 *  commands (no editor state needed) are reachable when no editor is focused. */
export function makeGlobalChordMap(overrides?: ChordOverrides): Map<string, Command> {
  return new Map(
    COMMANDS.filter((c) => c.command)
      .map((c) => ({ c, chord: effectiveChord(c, overrides) }))
      .filter((x) => x.chord && isSafeChord(x.chord))
      .map(({ c, chord }) => [normChord(chord as string), c]),
  );
}
const DEFAULT_GLOBAL_MAP = makeGlobalChordMap();

// Identity-keyed cache: cfg.chords is replaced (never mutated) on a rebind, so
// the document-level keydown handler can reuse the map instead of rebuilding it
// on every keystroke.
let cachedOverrides: ChordOverrides | undefined;
let cachedGlobalMap: Map<string, Command> = DEFAULT_GLOBAL_MAP;

/** `makeGlobalChordMap`, memoized on the overrides object identity. */
export function globalChordMap(overrides?: ChordOverrides): Map<string, Command> {
  if (!overrides) return DEFAULT_GLOBAL_MAP;
  if (overrides !== cachedOverrides) {
    cachedOverrides = overrides;
    cachedGlobalMap = makeGlobalChordMap(overrides);
  }
  return cachedGlobalMap;
}

/** The command a keyboard event triggers when no editor is focused, or undefined. */
export function globalCommandForEvent(
  e: KeyEventLike,
  map: Map<string, Command> = DEFAULT_GLOBAL_MAP,
): Command | undefined {
  return commandForEvent(map, e);
}

/**
 * Decide which AppCommand a key event should trigger at the DOCUMENT level (the
 * fallback for when no editor is mounted, e.g. the empty state). Returns null when
 * an overlay is open (`enabled` false) or an input/editor owns focus
 * (`editingTarget`), or when the chord isn't a global command. Pure — the hook
 * computes `ctx` from React state + the focused element; this is the testable core.
 */
export function resolveGlobalChord(
  e: KeyEventLike,
  ctx: { enabled: boolean; editingTarget: boolean },
  map?: Map<string, Command>,
): AppCommand | null {
  if (!ctx.enabled || ctx.editingTarget) return null;
  return globalCommandForEvent(e, map)?.command ?? null;
}

/** Commands shown in the searchable command palette. */
export const paletteCommands = COMMANDS.filter((c) => c.inPalette !== false);
/** Commands shown in the cheatsheet. */
export const cheatsheetCommands = COMMANDS.filter((c) => c.inCheatsheet !== false);
/** Commands with a which-key leader binding. */
export const leaderCommands = COMMANDS.filter((c) => c.leader);
