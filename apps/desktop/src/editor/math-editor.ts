// math-editor.ts — editing a math node's LaTeX. The stock BlockMath/InlineMath
// render KaTeX and nothing else, so a formula could never change after it was
// typed. This adds a plain-DOM popover (popover.ts): a textarea holding the
// source, a live KaTeX preview that shows render errors inline, Enter to apply
// (Mod-Enter in block math, where Enter is a newline), Esc to cancel. Applying
// nothing removes the node.
//
// It opens on a click on a math node, on Enter with a math node selected, and
// through the `editMath` command (palette, `:math`) when the caret is on or
// next to one. The slash menu's math items open it for a NEW node, which is
// inserted only when the popover applies: nothing half-made ever reaches the
// doc (or the 800ms autosave), and Esc leaves the note as it was.
//
// KaTeX is imported statically, like math.ts: it rides in its own chunk that
// loads with the editor chunk, never at first paint (check-editor-lazy).
import { render as renderKatex } from "katex";
import { Extension, type Editor } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import type { Node as PMNode, ResolvedPos } from "@tiptap/pm/model";
import {
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { chordLabel } from "./commands";
import { syncDomSelection } from "./dom-selection";
import { closePopoverFor, openPopover } from "./popover";

export type MathKind = "inlineMath" | "blockMath";

const isMath = (n: PMNode | null | undefined): n is PMNode =>
  !!n && (n.type.name === "inlineMath" || n.type.name === "blockMath");

/** What the popover edits: the math node at `pos`, or (`isNew`) a node of
 *  `kind` to insert at `pos` when the popover applies. */
export interface MathTarget {
  pos: number;
  kind: MathKind;
  isNew: boolean;
}

const existing = (pos: number, node: PMNode): MathTarget => ({
  pos,
  kind: node.type.name as MathKind,
  isNew: false,
});

/** The math node the caret is on or next to: a selected math node, inline
 *  math touching the caret, or block math beside the caret's textblock when
 *  the caret sits at that edge of it. */
export function mathAt(state: EditorState): MathTarget | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && isMath(sel.node)) return existing(sel.from, sel.node);
  const $h = sel.$head;
  if (isMath($h.nodeAfter)) return existing($h.pos, $h.nodeAfter);
  if (isMath($h.nodeBefore)) return existing($h.pos - $h.nodeBefore.nodeSize, $h.nodeBefore);
  if ($h.parent.isTextblock && $h.depth > 0) {
    if ($h.parentOffset === 0) {
      const $b = state.doc.resolve($h.before());
      if (isMath($b.nodeBefore)) return existing($b.pos - $b.nodeBefore.nodeSize, $b.nodeBefore);
    }
    if ($h.parentOffset === $h.parent.content.size) {
      const $a = state.doc.resolve($h.after());
      if (isMath($a.nodeAfter)) return existing($a.pos, $a.nodeAfter);
    }
  }
  return null;
}

/** Where a new math node of `kind` goes for the caret. Block math beside an
 *  empty LAST block goes before it, so the caret still has a line below. */
export function newMathTarget(state: EditorState, kind: MathKind): MathTarget {
  const $f = state.selection.$from;
  if (kind === "blockMath" && $f.depth > 0 && $f.parent.isTextblock && !$f.parent.content.size) {
    const parent = $f.node($f.depth - 1);
    if ($f.index($f.depth - 1) === parent.childCount - 1) {
      return { pos: $f.before(), kind, isNew: true };
    }
  }
  return { pos: $f.pos, kind, isNew: true };
}

/** The LaTeX as it will be stored. Block math is trimmed, as its tokenizer
 *  trims on parse; inline math is one line, since a blank line would end the
 *  paragraph around it. */
export function normalizeLatex(kind: MathKind, raw: string): string {
  return kind === "inlineMath" ? raw.replace(/\s*\n\s*/g, " ").trim() : raw.trim();
}

/** Why `latex` can't be saved, or null. A `$` ends the math on disk in both
 *  forms, so it would reopen as text. */
export function latexProblem(latex: string): string | null {
  return latex.includes("$") ? "Markdown ends the math at a $. Remove it to apply." : null;
}

// prosemirror-gapcursor's own validity test, public at runtime but missing
// from its typings.
const gapValid = (GapCursor as unknown as { valid: ($pos: ResolvedPos) => boolean }).valid;

/** The caret right after a math node that ends at `end`: the start of the
 *  next textblock, else a gap cursor there (block math as the last block). */
function caretAfter(doc: PMNode, end: number, kind: MathKind): Selection {
  const $end = doc.resolve(end);
  if (kind === "inlineMath") return TextSelection.create(doc, end);
  if ($end.nodeAfter?.isTextblock) return TextSelection.create(doc, end + 1);
  if (gapValid($end)) return new GapCursor($end);
  return Selection.near($end, 1);
}

/**
 * Apply `raw` to the target in ONE transaction: update the node, delete it
 * (empty LaTeX), or insert it (a new target), and with `moveCaret`, put the
 * caret right after it. Returns false, changing nothing, when the LaTeX can't
 * be saved or the target is no longer there.
 */
export function applyMath(
  editor: Editor,
  target: MathTarget,
  raw: string,
  moveCaret = true,
): boolean {
  const latex = normalizeLatex(target.kind, raw);
  if (latexProblem(latex)) return false;
  const { pos, kind, isNew } = target;
  const block = kind === "blockMath";
  const node = editor.state.doc.nodeAt(pos);
  if (!isNew && node?.type.name !== kind) return false;

  let chain = editor.chain();
  if (isNew) {
    if (latex) {
      chain = block
        ? chain.insertBlockMath({ latex, pos })
        : chain.insertInlineMath({ latex, pos });
    }
  } else if (!latex) {
    chain = block ? chain.deleteBlockMath({ pos }) : chain.deleteInlineMath({ pos });
  } else if (latex !== node!.attrs.latex) {
    chain = block ? chain.updateBlockMath({ latex, pos }) : chain.updateInlineMath({ latex, pos });
  }
  if (moveCaret) {
    chain = chain.command(({ tr }) => {
      const doc = tr.doc;
      if (!latex) {
        // Removed, or nothing inserted: the caret goes where the node was.
        const at = Math.min(tr.mapping.map(pos), doc.content.size);
        tr.setSelection(Selection.near(doc.resolve(at)));
      } else {
        // An insert may replace the empty paragraph around `pos`; mapping
        // `pos` forward lands right after the new node either way.
        const end = isNew ? tr.mapping.map(pos, 1) : pos + node!.nodeSize;
        tr.setSelection(caretAfter(doc, end, kind));
      }
      return true;
    });
  }
  return chain.run();
}

/** Hand focus back to the editor after the popover closes. Selection is
 *  already in state; the DOM selection is forced to match it (the WebKit rule
 *  for programmatic selection on the keyboard path). */
function refocus(editor: Editor): void {
  if (editor.isDestroyed) return;
  editor.view.focus();
  if (editor.state.selection instanceof TextSelection) syncDomSelection(editor);
}

const MOD_ENTER = chordLabel("Mod-Enter");

/** Open the math popover on `target`. */
export function openMathEditor(editor: Editor, target: MathTarget, anchorPos = target.pos): void {
  if (editor.isDestroyed) return;
  const view = editor.view;
  const block = target.kind === "blockMath";
  const node = target.isNew ? null : editor.state.doc.nodeAt(target.pos);
  if (!target.isNew && node?.type.name !== target.kind) return;
  const initial = (node?.attrs.latex as string | undefined) ?? "";

  const nodeDom = () => {
    if (target.isNew) return null;
    const dom = view.nodeDOM(target.pos);
    return dom instanceof HTMLElement && dom.isConnected ? dom : null;
  };
  const marked = nodeDom();
  marked?.classList.add("is-editing");

  let done = false;
  const finish = () => {
    done = true;
    marked?.classList.remove("is-editing");
    pop.close();
  };

  const pop = openPopover({
    className: "av-mathpop",
    owner: editor,
    anchor: () => {
      if (editor.isDestroyed) return null;
      if (!target.isNew) return nodeDom()?.getBoundingClientRect() ?? null;
      try {
        const c = view.coordsAtPos(anchorPos);
        return new DOMRect(c.left, c.top, 0, c.bottom - c.top);
      } catch {
        return null;
      }
    },
    // A click elsewhere keeps the edit (losing typed LaTeX to a stray click
    // is worse) and leaves the caret where that click puts it.
    onDismiss: () => {
      if (done) return;
      done = true;
      marked?.classList.remove("is-editing");
      if (!editor.isDestroyed) applyMath(editor, target, input.value, false);
    },
  });

  const input = document.createElement("textarea");
  input.className = "av-mathpop-input";
  input.spellcheck = false;
  input.autocapitalize = "off";
  input.placeholder = block ? "LaTeX, like \\int_0^1 x^2 \\, dx" : "LaTeX, like e^{i\\pi}";
  input.value = initial;
  input.setAttribute("aria-label", block ? "Block math LaTeX" : "Inline math LaTeX");

  const preview = document.createElement("div");
  preview.className = "av-mathpop-preview";

  const foot = document.createElement("div");
  foot.className = "av-mathpop-foot";
  const hint = document.createElement("span");
  hint.className = "av-mathpop-hint";
  hint.textContent = `${block ? MOD_ENTER : "Enter"} to apply, Esc to cancel`;
  const applyBtn = document.createElement("button");
  applyBtn.type = "button";
  applyBtn.className = "av-mathpop-apply";
  applyBtn.textContent = target.isNew ? "Insert" : "Apply";
  foot.append(hint, applyBtn);
  pop.el.append(input, preview, foot);

  const fit = () => {
    const lines = input.value.split("\n").length;
    input.rows = Math.min(10, Math.max(block ? 3 : 1, lines));
  };
  const render = () => {
    const latex = normalizeLatex(target.kind, input.value);
    const problem = latexProblem(latex);
    preview.classList.remove("is-error", "is-empty");
    if (problem) {
      preview.textContent = problem;
      preview.classList.add("is-error");
    } else if (!latex) {
      preview.textContent = target.isNew
        ? "Type LaTeX to preview it."
        : "Applying removes this math.";
      preview.classList.add("is-empty");
    } else {
      try {
        renderKatex(latex, preview, { throwOnError: true, displayMode: block });
      } catch (e) {
        preview.textContent = e instanceof Error ? e.message : String(e);
        preview.classList.add("is-error");
      }
    }
    applyBtn.disabled = !!problem;
    pop.place();
  };

  const apply = () => {
    if (done || editor.isDestroyed) return;
    if (!applyMath(editor, target, input.value)) {
      render(); // the reason is already in the preview
      return;
    }
    finish();
    refocus(editor);
  };
  const cancel = () => {
    if (done) return;
    finish();
    if (editor.isDestroyed) return;
    // Back to the caret after the node (or where the new one would have gone).
    const state = editor.state;
    const n = state.doc.nodeAt(target.pos);
    const sel =
      !target.isNew && n?.type.name === target.kind
        ? caretAfter(state.doc, target.pos + n.nodeSize, target.kind)
        : Selection.near(state.doc.resolve(Math.min(anchorPos, state.doc.content.size)));
    editor.view.dispatch(state.tr.setSelection(sel));
    refocus(editor);
  };

  input.addEventListener("input", () => {
    fit();
    render();
  });
  // On the panel, not the textarea: Tab can move focus to the Apply button,
  // and Esc must still cancel from there.
  pop.el.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (!block && !e.shiftKey))) {
      e.preventDefault();
      apply();
    }
  });
  // Keep the textarea focused through the click (Chromium focuses buttons).
  applyBtn.addEventListener("mousedown", (e) => e.preventDefault());
  applyBtn.addEventListener("click", apply);

  fit();
  render();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

/** Open the popover for a NEW math node at the caret. Runs on the next task:
 *  the slash menu calls this from a keydown, and moving focus out of the
 *  editor inside that keydown is the WebKit trap the reassert pattern avoids. */
export function openNewMath(editor: Editor, kind: MathKind): void {
  setTimeout(() => {
    if (editor.isDestroyed) return;
    const anchor = editor.state.selection.from;
    openMathEditor(editor, newMathTarget(editor.state, kind), anchor);
  }, 0);
}

/** The `editMath` command: open the popover on the math at the caret. */
export function editMathAtCaret(editor: Editor): boolean {
  const target = mathAt(editor.state);
  if (!target) return false;
  openMathEditor(editor, target);
  return true;
}

/** Click a math node, or press Enter on a selected one, to edit it. The
 *  priority sits above the vim layer (1500), which reads Enter as `j`, and
 *  the base keymap, whose Enter would replace the selected node. */
export const MathEditing = Extension.create({
  name: "nsMathEditing",
  priority: 1600,

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const sel = editor.state.selection;
        if (!(sel instanceof NodeSelection) || !isMath(sel.node)) return false;
        const target = existing(sel.from, sel.node);
        setTimeout(() => openMathEditor(editor, target), 0);
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const onClick = (
      view: EditorView,
      node: PMNode,
      nodePos: number,
      event: MouseEvent,
      direct: boolean,
    ): boolean => {
      if (!direct || !isMath(node) || !view.editable) return false;
      if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey) return false;
      openMathEditor(editor, existing(nodePos, node));
      return true;
    };
    return [
      new Plugin({
        key: new PluginKey("nsMathEditing"),
        props: {
          handleClickOn: (view, _pos, node, nodePos, event, direct) =>
            onClick(view, node, nodePos, event, direct),
          // ProseMirror counts a second click within 500ms as a double
          // click, which skips handleClickOn: click, Esc, click again.
          handleDoubleClickOn: (view, _pos, node, nodePos, event, direct) =>
            onClick(view, node, nodePos, event, direct),
        },
      }),
    ];
  },

  onDestroy() {
    closePopoverFor(this.editor);
  },
});
