// find-bar.tsx — the docked in-note find UI over find.ts. Top-docked like the
// old CM search panel; Enter/Shift-Enter (or the ‹ › buttons) cycle, Esc
// closes the BAR but leaves the query and its highlights lit (hlsearch
// parity — F3 keeps working; clearing is the ✕ button or an empty query).
import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { clearFind, currentFindQuery, findCounts, findNext, findPrev, setFindQuery } from "./find";

/** The selected text when it is one non-blank line, else null. */
function selectionQuery(editor: Editor): string | null {
  const { from, to, empty } = editor.state.selection;
  if (empty) return null;
  const text = editor.state.doc.textBetween(from, to, "\n");
  return text.trim() && !text.includes("\n") ? text : null;
}

export function FindBar(props: {
  editor: Editor;
  /** vim: the cursor parks ON a match, so Enter searches from past it. */
  skipCurrent?: boolean;
  onClose: () => void;
}) {
  const { editor } = props;
  const next = () => findNext(editor, props.skipCurrent);
  const inputRef = useRef<HTMLInputElement>(null);
  // A one-line selection seeds the query (the find bar convention); else the
  // last query, still lit (hlsearch parity). Read here, applied on mount.
  const [seed] = useState(() => selectionQuery(editor));
  const [query, setQuery] = useState(() => seed ?? currentFindQuery(editor));
  const [counts, setCounts] = useState<[number, number]>(() => findCounts(editor));

  // Identity-stable when nothing changed: this runs on EVERY editor
  // transaction while the bar is open (caret moves included), and a fresh
  // tuple each time re-rendered the bar per keystroke.
  const refresh = () =>
    setCounts((prev) => {
      const fresh = findCounts(editor);
      return prev[0] === fresh[0] && prev[1] === fresh[1] ? prev : fresh;
    });

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    // count updates ride the editor's own transactions (matches move on edits)
    const onTr = () => refresh();
    editor.on("transaction", onTr);
    // subscribed first, so the seed's own transaction refreshes the count
    if (seed !== null && seed !== currentFindQuery(editor)) setFindQuery(editor, seed);
    return () => {
      editor.off("transaction", onTr);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = (q: string) => {
    setQuery(q);
    setFindQuery(editor, q);
    refresh();
  };

  return (
    <div className="av-find">
      <input
        ref={inputRef}
        className="av-find-input"
        type="text"
        placeholder="find in note"
        value={query}
        onChange={(e) => apply(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) findPrev(editor);
            else next();
            refresh();
          } else if (e.key === "Escape") {
            e.preventDefault();
            props.onClose();
            editor.view.focus();
          } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
            // Mod-f toggles: pressing it with the bar's input focused closes it
            e.preventDefault();
            props.onClose();
            editor.view.focus();
          }
        }}
      />
      <span className="av-find-count">
        {counts[1] === 0 ? (query ? "0" : "") : `${counts[0] || "–"}/${counts[1]}`}
      </span>
      <button
        type="button"
        className="av-find-btn"
        title="previous match (Shift-Enter)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          findPrev(editor);
          refresh();
        }}
      >
        ‹
      </button>
      <button
        type="button"
        className="av-find-btn"
        title="next match (Enter)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          next();
          refresh();
        }}
      >
        ›
      </button>
      <button
        type="button"
        className="av-find-btn av-find-close"
        title="clear highlights and close"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          clearFind(editor);
          props.onClose();
          editor.view.focus();
        }}
      >
        ✕
      </button>
    </div>
  );
}
