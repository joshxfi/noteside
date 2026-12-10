// format.ts — the Format group's editor actions (commands.ts), run through the
// editor's own chain, and the shield over Tiptap's built-in format keymaps.
//
// The command table owns these chords. The chord layer (priority 2000) runs
// a bound chord and stops the event there, so a command fires once. The
// shield then swallows Tiptap's stock bindings for the same actions, so a
// rebind or an unbind in `~/.notesiderc` is the whole story: an unbound
// italic does nothing on Mod-i instead of falling through to Tiptap's Mod-i,
// and an unbound sidebar toggle doesn't turn Mod-b into bold. Swallowing
// matters (returning true makes ProseMirror preventDefault): a key nobody
// handles reaches contenteditable, which applies its own bold and italic.
import { type ChainedCommands, type Editor, Extension } from "@tiptap/core";
import type { FormatAction } from "./commands";

const RUN: Record<FormatAction, (c: ChainedCommands) => ChainedCommands> = {
  bold: (c) => c.toggleBold(),
  italic: (c) => c.toggleItalic(),
  strike: (c) => c.toggleStrike(),
  code: (c) => c.toggleCode(),
  heading1: (c) => c.toggleHeading({ level: 1 }),
  heading2: (c) => c.toggleHeading({ level: 2 }),
  heading3: (c) => c.toggleHeading({ level: 3 }),
  bulletList: (c) => c.toggleBulletList(),
  orderedList: (c) => c.toggleOrderedList(),
  taskList: (c) => c.toggleTaskList(),
  blockquote: (c) => c.toggleBlockquote(),
  codeBlock: (c) => c.toggleCodeBlock(),
};

export function isFormatAction(action: string): action is FormatAction {
  return Object.prototype.hasOwnProperty.call(RUN, action);
}

/** Run a format action at the selection. focus() is a no-op from a chord
 *  (the editor has focus) and refocuses after the palette. False when the
 *  action can't apply there (a heading inside a table cell, say). */
export function runFormat(editor: Editor, action: FormatAction): boolean {
  return RUN[action](editor.chain().focus()).run();
}

/** Tiptap's own bindings for the actions above, as the installed extensions
 *  declare them (bold, italic, strike, code, heading, the three lists,
 *  blockquote, code block). Heading levels 4 to 6 have no command and keep
 *  their stock Mod-Alt-4..6. */
const STOCK_FORMAT_KEYS = [
  "Mod-b",
  "Mod-B",
  "Mod-i",
  "Mod-I",
  "Mod-Shift-s",
  "Mod-e",
  "Mod-Alt-1",
  "Mod-Alt-2",
  "Mod-Alt-3",
  "Mod-Shift-7",
  "Mod-Shift-8",
  "Mod-Shift-9",
  "Mod-Shift-b",
  "Mod-Alt-c",
];

/** Below the vim layer (1500) and the chord layer (2000), above every stock
 *  keymap (100). */
export const FormatKeyShield = Extension.create({
  name: "nsFormatKeyShield",
  priority: 1200,
  addKeyboardShortcuts() {
    return Object.fromEntries(STOCK_FORMAT_KEYS.map((key) => [key, () => true]));
  },
});
