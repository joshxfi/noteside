// Notebook switcher overlay — pick a recently-opened notebook (folder), create a
// new one, or open an existing folder. Opened from the titlebar folder button,
// Mod-o, or :notebook. Reuses the finder chrome (fnd-*) for the scrim/panel/input/
// rows, with a compact single-column list (nb-*) since it has no preview pane.
// ↑↓ move, Enter switch/open, Esc close. The current notebook is marked and sits
// at the top; the initial selection lands on the most-recent OTHER notebook, so
// Enter is a quick alt-tab. "New notebook…" opens an in-overlay create form (name
// + a parent location you can change with Mod-o or the "change" button); Esc
// backs out of it to the list.
import { useEffect, useMemo, useRef, useState } from "react";
import { IconFolderOpen, IconFolderPlus } from "@tabler/icons-react";
import { backend, type NotebookRef } from "../backend";
import { chordLabel, eventChord } from "../editor/commands";
import {
  clampStep,
  listStep,
  parentDir,
  pointerMoved,
  scrollRowIntoView,
  rankFuzzy,
} from "./list-nav";
import { Marked } from "./finder";

// The create form's "change location" key, Mod-o: the switcher's own chord,
// reused inside the form, where it has nothing else to do.
const PICK_LOCATION = "Mod-o";

function ago(ms: number, now: number): string {
  if (!ms) return "";
  const d = Math.round((now - ms) / 86_400_000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 7) return `${d}d ago`;
  const w = Math.round(d / 7);
  if (w < 5) return `${w}w ago`;
  return `${Math.round(d / 30)}mo ago`;
}

export function NotebookSwitcher({
  current,
  onSwitch,
  onOpenFolder,
  onCreate,
  onClose,
}: {
  current: string | null;
  onSwitch: (path: string) => void;
  onOpenFolder: () => void;
  onCreate: (parent: string, name: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  // null = "the default pick" (derived below); a number once the user moved it.
  const [sel, setSel] = useState<number | null>(null);
  const [notebooks, setNotebooks] = useState<NotebookRef[]>([]);
  const [now] = useState(() => Date.now());
  // create mode: an in-overlay form for a new notebook (name + parent location).
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Pointer-driven selection must not auto-scroll (see finder.tsx: scrolling
  // under a stationary cursor re-fires the hover — a feedback loop).
  const selByPointer = useRef(false);
  const moved = useRef(pointerMoved());
  const hoverSel = (i: number, e: { clientX: number; clientY: number }) => {
    if (!moved.current(e)) return; // synthetic hover under a stationary cursor
    selByPointer.current = true;
    setSel(i);
  };

  useEffect(() => {
    let alive = true;
    backend
      .listNotebooks()
      .then((ns) => alive && setNotebooks(ns))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const q = query.trim().toLowerCase();
  // Ranked by the folder name. The full path counts only as a contiguous match
  // and below any name match: as a scattered subsequence, an absolute path
  // matched almost every query.
  const ranked = useMemo(
    () =>
      rankFuzzy(notebooks, q, (n) => [{ text: n.name }, { text: n.path, offset: -290, min: 100 }]),
    [notebooks, q],
  );
  const filtered = useMemo(() => ranked.map((r) => r.item), [ranked]);

  // The default pick: while filtering, the top match; with an empty query, the
  // most-recent OTHER notebook (alt-tab). Derived at render — so it re-derives
  // as the notebook list loads, with no effect and no extra render — until the
  // user moves the selection (arrows/hover); typing or toggling create mode
  // hands it back to the default.
  const defaultSel = q
    ? 0
    : Math.max(
        0,
        filtered.findIndex((n) => n.path !== current),
      );
  const selIdx = sel ?? defaultSel;
  const onQueryChange = (value: string) => {
    setQuery(value);
    selByPointer.current = false;
    setSel(null);
  };

  // Focus the shared input: the filter (list mode) or the name field (create mode).
  useEffect(() => {
    inputRef.current?.focus();
  }, [creating]);

  useEffect(() => {
    if (!creating && !selByPointer.current) scrollRowIntoView(listRef.current, selIdx);
  }, [selIdx, filtered, creating]);

  // Action rows live just past the notebook rows: [notebooks…, New, Open folder].
  const newIndex = filtered.length;
  const openIndex = filtered.length + 1;
  const count = filtered.length + 2;

  // A query that matched nothing is usually the name the user wants, so the
  // form starts with it.
  const enterCreate = () => {
    setName(query.trim());
    setParent(parentDir(current));
    setSel(null);
    moved.current = pointerMoved(); // the rows unmount; see the Esc branch below
    setCreating(true);
  };
  const pickParent = async () => {
    const p = await backend.pickNotebook();
    if (p) setParent(p);
    inputRef.current?.focus();
  };
  const submitCreate = () => {
    if (name.trim() && parent) {
      onCreate(parent, name.trim());
      onClose();
    }
  };

  const run = (i: number) => {
    if (i === newIndex) {
      enterCreate();
      return;
    }
    if (i === openIndex) {
      onOpenFolder();
      onClose();
      return;
    }
    const nb = filtered[i];
    if (nb) {
      onSwitch(nb.path);
      onClose();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // IME composition owns Enter/arrows
    selByPointer.current = false;
    if (creating) {
      if (e.key === "Escape") {
        e.preventDefault();
        setSel(null); // the list reopens on its default pick
        // The rows remount under a pointer that may have moved while they were
        // gone — re-seed the motion guard so the remount's synthetic hover
        // can't steal the selection.
        moved.current = pointerMoved();
        setCreating(false); // back to the list, not all the way out
      } else if (e.key === "Enter") {
        e.preventDefault();
        // with no location yet, Enter asks for one rather than doing nothing
        if (parent) submitCreate();
        else void pickParent();
      } else if (eventChord(e) === PICK_LOCATION) {
        e.preventDefault(); // the browser's own Ctrl-O is "open file"
        void pickParent();
      } else if (e.key === "Tab") {
        e.preventDefault(); // the form has one field; Tab must not leave the overlay
      }
      return; // other keys type into the name field
    }
    const step = listStep(e, { tab: true });
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (step !== null) {
      e.preventDefault();
      setSel(clampStep(selIdx, step, count));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(selIdx);
    }
  };

  // listbox option attributes for row i (the input points at the selected one)
  const option = (i: number) => ({
    id: `nb-opt-${i}`,
    role: "option",
    "aria-selected": i === selIdx,
  });

  return (
    <div className="fnd-scrim" onMouseDown={onClose}>
      <div
        className="fnd-panel nb-panel"
        role="dialog"
        aria-modal="true"
        aria-label={creating ? "New notebook" : "Switch notebook"}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="fnd-head">
          <span className="fnd-promptchar">{creating ? "new notebook ›" : "notebook ›"}</span>
          <input
            ref={inputRef}
            className="fnd-input"
            value={creating ? name : query}
            spellCheck={false}
            {...(creating
              ? { "aria-label": "Notebook name" }
              : {
                  role: "combobox",
                  "aria-controls": "nb-listbox",
                  "aria-expanded": true,
                  "aria-autocomplete": "list" as const,
                  "aria-activedescendant": `nb-opt-${selIdx}`,
                })}
            placeholder={creating ? "notebook name…" : "switch or open a notebook…"}
            onChange={(e) => (creating ? setName(e.target.value) : onQueryChange(e.target.value))}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className="fnd-x"
            tabIndex={-1}
            aria-label="close"
            title="close (Esc)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {creating ? (
          <div className="nb-create">
            <div className="nb-createloc">
              <span className="nb-createlabel">in</span>
              <span className="nb-createpath">{parent || "choose a location…"}</span>
              <button
                type="button"
                className="nb-change"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void pickParent()}
              >
                change <b aria-hidden="true">{chordLabel(PICK_LOCATION)}</b>
              </button>
            </div>
            {!parent && (
              <div className="nb-createhint">
                pick a location before creating. Enter or {chordLabel(PICK_LOCATION)} picks one.
              </div>
            )}
            {/* Enter's pointer twin — without it a mouse user reaches this form
                and has no way to actually create */}
            <div className="nb-createactions">
              <button
                type="button"
                className="cfm-btn primary"
                tabIndex={-1}
                disabled={!name.trim() || !parent}
                onMouseDown={(e) => e.preventDefault()}
                onClick={submitCreate}
              >
                Create notebook <b aria-hidden="true">↵</b>
              </button>
            </div>
          </div>
        ) : (
          <div
            className="nb-list"
            ref={listRef}
            id="nb-listbox"
            role="listbox"
            aria-label="Notebooks"
          >
            {ranked.map(({ item: nb, field, positions }, i) => (
              <div
                key={nb.path}
                {...option(i)}
                className={"fnd-row" + (i === selIdx ? " is-sel" : "")}
                onMouseEnter={(e) => i !== selIdx && hoverSel(i, e)}
                onMouseMove={(e) => i !== selIdx && hoverSel(i, e)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run(i)}
              >
                <span className="fnd-name">
                  <Marked text={nb.name} positions={field === 0 ? positions : []} />
                </span>
                <span className="fnd-path">
                  <Marked text={nb.path} positions={field === 1 ? positions : []} />
                </span>
                <span className="fnd-frec">
                  {nb.path === current ? "current" : ago(nb.lastOpened, now)}
                </span>
              </div>
            ))}
            <div
              {...option(newIndex)}
              className={"fnd-row nb-open" + (selIdx === newIndex ? " is-sel" : "")}
              onMouseEnter={(e) => selIdx !== newIndex && hoverSel(newIndex, e)}
              onMouseMove={(e) => selIdx !== newIndex && hoverSel(newIndex, e)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(newIndex)}
            >
              <IconFolderPlus className="nb-openicon" size={15} aria-hidden="true" />
              <span className="fnd-name">New notebook…</span>
            </div>
            <div
              {...option(openIndex)}
              className={"fnd-row nb-open" + (selIdx === openIndex ? " is-sel" : "")}
              onMouseEnter={(e) => selIdx !== openIndex && hoverSel(openIndex, e)}
              onMouseMove={(e) => selIdx !== openIndex && hoverSel(openIndex, e)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(openIndex)}
            >
              <IconFolderOpen className="nb-openicon" size={15} aria-hidden="true" />
              <span className="fnd-name">Open folder…</span>
            </div>
          </div>
        )}

        <div className="fnd-foot">
          <span className="fnd-hint">
            {creating ? (
              <>
                <b>↵</b> {parent ? "create" : "pick location"} · <b>{chordLabel(PICK_LOCATION)}</b>{" "}
                location · <b>Esc</b> back
              </>
            ) : (
              <>
                <b>↑↓</b> move · <b>↵</b> open · <b>Esc</b> close
              </>
            )}
          </span>
          <span className="fnd-count">
            {filtered.length} {filtered.length === 1 ? "notebook" : "notebooks"}
          </span>
        </div>
      </div>
    </div>
  );
}
