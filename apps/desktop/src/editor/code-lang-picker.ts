// code-lang-picker.ts — the code block's language picker: a filterable list
// in a popover (popover.ts) over the languages code-block.ts can highlight,
// plus "plain text". Opened by the block's language label and by the
// `setCodeLanguage` command (palette, `:lang`). Type to filter, ↑↓ (or
// Ctrl-n/p) to move, Enter to choose, Esc to cancel; focus goes back to the
// code block either way.
//
// Choosing writes the fence's info string as ONE setNodeMarkup. The NodeView's
// update() then asks for the grammar, and its arrival refreshes highlighting
// through code-block.ts's meta-only transaction, which never touches the doc.
import type { Editor } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { pointerMoved, scrollRowIntoView, subseq } from "../components/list-nav";
import { syncDomSelection } from "./dom-selection";
import { openPopover } from "./popover";

export const PLAIN_TEXT = "plain text";

export interface LangRow {
  label: string;
  /** What the fence gets; null writes no info string. */
  value: string | null;
}

/** The rows for `query`: plain text, then every language whose name fuzzy
 *  matches or that an alias starting with the query points to (`js` finds
 *  javascript). A query that names no listed language is offered as-is, so a
 *  fence can carry a language this app doesn't highlight. */
export function filterLanguages(
  query: string,
  languages: readonly string[],
  aliases: Readonly<Record<string, string>>,
): LangRow[] {
  const q = query.trim().toLowerCase();
  const rows: LangRow[] = [];
  if (subseq(q, PLAIN_TEXT)) rows.push({ label: PLAIN_TEXT, value: null });
  for (const lang of languages) {
    const viaAlias =
      !!q && Object.entries(aliases).some(([a, to]) => to === lang && a.startsWith(q));
    if (subseq(q, lang) || viaAlias) rows.push({ label: lang, value: lang });
  }
  const custom = q.replace(/[\s`]/g, "");
  if (custom && custom !== PLAIN_TEXT && !languages.includes(custom) && !aliases[custom]) {
    rows.push({ label: `use "${custom}"`, value: custom });
  }
  return rows;
}

/** The code block holding the caret (or selected whole), as its position. */
export function codeBlockAt(state: EditorState, typeName = "codeBlock"): number | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === typeName) return sel.from;
  const $h = sel.$head;
  for (let d = $h.depth; d > 0; d--) {
    if ($h.node(d).type.name === typeName) return $h.before(d);
  }
  return null;
}

/** Point the caret into the block at `pos` unless it is already inside it. */
function caretIntoBlock(state: EditorState, pos: number): TextSelection | null {
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  const { from, to } = state.selection;
  if (from > pos && to < pos + node.nodeSize && state.selection instanceof TextSelection) {
    return null;
  }
  return TextSelection.create(state.doc, pos + 1);
}

/**
 * Set the language of the code block at `pos` in one transaction, with
 * `moveCaret` putting the caret into the block. Choosing the language it
 * already has changes nothing. False when `pos` holds no code block.
 */
export function setCodeLanguage(
  editor: Editor,
  pos: number,
  language: string | null,
  moveCaret = true,
): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !node.type.spec.code) return false;
  const same = ((node.attrs.language as string | null) || null) === (language || null);
  return editor
    .chain()
    .command(({ tr, state }) => {
      if (!same) tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: language || null });
      const caret = moveCaret ? caretIntoBlock(state, pos) : null;
      if (caret) tr.setSelection(TextSelection.create(tr.doc, caret.from));
      return true;
    })
    .run();
}

function refocus(editor: Editor): void {
  if (editor.isDestroyed) return;
  editor.view.focus();
  if (editor.state.selection instanceof TextSelection) syncDomSelection(editor);
}

/** Open the picker for the code block at `pos`. */
export function openLanguagePicker(
  editor: Editor,
  pos: number,
  languages: readonly string[],
  aliases: Readonly<Record<string, string>>,
  canonical: (lang: string | null | undefined) => string | null,
): void {
  if (editor.isDestroyed) return;
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !node.type.spec.code) return;
  const view = editor.view;
  const current = canonical(node.attrs.language as string | null) ?? null;

  let done = false;
  const pop = openPopover({
    className: "av-langpick",
    owner: editor,
    anchor: () => {
      if (editor.isDestroyed) return null;
      const dom = view.nodeDOM(pos);
      const label = dom instanceof HTMLElement ? dom.querySelector(".av-code-lang") : null;
      return label?.isConnected ? label.getBoundingClientRect() : null;
    },
    onDismiss: () => {
      done = true;
    },
  });

  const input = document.createElement("input");
  input.type = "text";
  input.className = "av-langpick-input";
  input.placeholder = "Filter languages";
  input.spellcheck = false;
  input.autocapitalize = "off";
  input.setAttribute("aria-label", "Code block language");
  const list = document.createElement("div");
  list.className = "av-langpick-list";
  list.setAttribute("role", "listbox");
  pop.el.append(input, list);

  let rows: LangRow[] = [];
  let selected = 0;
  const moved = pointerMoved();

  const finish = (choice: LangRow | null) => {
    if (done) return;
    done = true;
    pop.close();
    if (editor.isDestroyed) return;
    // The row for the current language keeps the fence as written: the
    // picker opens on `typescript` for a ```ts block, and Enter there must
    // not rewrite `ts`.
    if (choice && choice.value !== current) setCodeLanguage(editor, pos, choice.value);
    else {
      const caret = caretIntoBlock(editor.state, pos);
      if (caret) editor.view.dispatch(editor.state.tr.setSelection(caret));
    }
    refocus(editor);
  };

  const paint = () => {
    for (let i = 0; i < list.children.length; i++) {
      list.children[i].classList.toggle("is-selected", i === selected);
      list.children[i].setAttribute("aria-selected", String(i === selected));
    }
    scrollRowIntoView(list, selected);
  };
  const render = () => {
    rows = filterLanguages(input.value, languages, aliases);
    selected = Math.min(selected, Math.max(0, rows.length - 1));
    list.textContent = "";
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "av-langpick-empty";
      empty.textContent = "No matching language";
      list.appendChild(empty);
    }
    rows.forEach((row, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "av-langpick-row" + (row.value === current ? " is-current" : "");
      btn.setAttribute("role", "option");
      btn.textContent = row.label;
      btn.addEventListener("mousedown", (e) => e.preventDefault()); // keep the input focused
      btn.addEventListener("click", () => finish(row));
      btn.addEventListener("mousemove", (e) => {
        if (!moved(e) || selected === i) return;
        selected = i;
        paint();
      });
      list.appendChild(btn);
    });
    paint();
    pop.place();
  };

  input.addEventListener("input", () => {
    selected = 0;
    render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const down = e.key === "ArrowDown" || (e.ctrlKey && e.key === "n");
    const up = e.key === "ArrowUp" || (e.ctrlKey && e.key === "p");
    if (down || up) {
      e.preventDefault();
      if (rows.length) selected = (selected + (down ? 1 : -1) + rows.length) % rows.length;
      paint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[selected];
      if (row) finish(row);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(null);
    } else if (e.key === "Tab") {
      e.preventDefault(); // focus stays in the picker
    }
  });

  render();
  // Open on the block's current language.
  const at = rows.findIndex((r) => r.value === current);
  if (at > 0) {
    selected = at;
    paint();
  }
  input.focus();
}
