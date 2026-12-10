// Keyboard shortcuts — the cheatsheet IS the keymap editor. A grouped, keyboard-
// navigable reference of every command's chord that you can also rebind in place:
// select a row (arrows), press Enter to record a new chord, Backspace (empty
// search) to unbind, the row's reset button to restore the default.
// Edits write cfg.chords (via onSetOverrides), which App persists + serializes to
// ~/.notesiderc as `bind` lines — so there is no separate data model here.
//
// Scope: the conventional Mod- chord layer only. Vim nmap/imap mappings live in
// ~/.notesiderc and are out of scope (noted in the footer).
import { useEffect, useMemo, useRef, useState } from "react";
import { IconSearch } from "@tabler/icons-react";
import {
  baseKeyChord,
  type ChordOverrides,
  chordConflict,
  chordLabel,
  type Command,
  effectiveChord,
  eventChord,
} from "../editor/commands";
import { isSafeChord } from "../shortcut";
import { trapTab } from "./focus-trap";
import { pointerMoved, subseq } from "./list-nav";

const GROUP_ORDER: Command["group"][] = ["Find", "Note", "Format", "View", "Settings", "Help"];
// Lone modifier keydowns are ignored while recording so the user can hold them.
const MODIFIERS = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "CapsLock", "OS"]);

interface CheatsheetProps {
  commands: Command[];
  overrides: ChordOverrides;
  onSetOverrides: (next: ChordOverrides) => void;
  onClose: () => void;
  /** Show (and search) each command's ex name, like `:find`. Only vim users
   *  have an ex bar; defaults on so an unwired caller keeps today's list. */
  vimMode?: boolean;
}

type Slot = { kind: "bound" | "unbound" | "none"; label: string };
function slotFor(c: Command, overrides: ChordOverrides): Slot {
  const eff = effectiveChord(c, overrides);
  if (eff) return { kind: "bound", label: chordLabel(eff) };
  if (overrides[c.id] === "") return { kind: "unbound", label: "None" };
  return { kind: "none", label: "Add shortcut" };
}

/** Why a recorded chord was refused: isSafeChord wants a modifier or an F-key. */
const unsafeMessage = (chord: string) =>
  `${chordLabel(chord)} would get in the way of typing. Include ⌘, Ctrl or Alt, or use a function key.`;

export function Cheatsheet({
  commands,
  overrides,
  onSetOverrides,
  onClose,
  vimMode = true,
}: CheatsheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState(0);
  const [recording, setRecording] = useState(false);
  // A pending conflict pins the TARGET command id at capture time: focus can
  // move (hover is gated below, but the filter can still reflow rows), and
  // resolving against "whatever row is focused now" bound the chord to the
  // wrong command.
  const [conflict, setConflict] = useState<{
    chord: string;
    targetId: string;
    otherId: string;
    otherTitle: string;
  } | null>(null);
  const [unsafeChord, setUnsafeChord] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Filter by action name, ex-command, and group — then flatten (group-ordered).
  // The flat index drives ↑↓ focus; empty groups drop out while searching.
  const q = query.trim().toLowerCase();
  const { groups, flat } = useMemo(() => {
    const match = (c: Command) =>
      subseq(q, c.title) ||
      subseq(q, c.group) ||
      (vimMode && (c.ex?.some((e) => subseq(q, e)) ?? false));
    let i = 0;
    const gs = GROUP_ORDER.map((g) => ({
      g,
      rows: commands.filter((c) => c.group === g && match(c)).map((c) => ({ c, i: i++ })),
    })).filter((grp) => grp.rows.length);
    return { groups: gs, flat: gs.flatMap((grp) => grp.rows.map((r) => r.c)) };
  }, [commands, q, vimMode]);

  // Pointer-driven focus must not auto-scroll (see finder.tsx: scrolling under
  // a stationary cursor re-fires the hover — a feedback loop).
  const focusByPointer = useRef(false);
  const moved = useRef(pointerMoved());
  const hoverFocus = (i: number, e: { clientX: number; clientY: number }) => {
    if (!moved.current(e)) return; // synthetic hover under a stationary cursor
    focusByPointer.current = true;
    setFocus(i);
  };
  // Typing re-filters the flat list, so the focused index would point at a
  // different row anyway — reset to the top match in the change handler itself
  // (the other pickers' behavior; no clamp-in-an-effect second render).
  const onQueryChange = (value: string) => {
    setQuery(value);
    focusByPointer.current = false;
    setFocus(0);
  };
  useEffect(() => {
    if (!focusByPointer.current) rowRefs.current[focus]?.scrollIntoView({ block: "nearest" });
  }, [focus]);

  // Apply one chord into a base overrides object. Reset (null), capturing the
  // command's own table default, or unbinding a command that has no default all
  // collapse to "no override" — so ~/.notesiderc stays free of redundant lines.
  // ("" on a command that HAS a default is a genuine unbind → `bind none <id>`.)
  const applyChord = (id: string, chord: string | null, base: ChordOverrides): ChordOverrides => {
    const def = commands.find((c) => c.id === id)?.chord;
    const next = { ...base };
    if (chord === null || chord === def || (chord === "" && def === undefined)) delete next[id];
    else next[id] = chord;
    return next;
  };
  const setChord = (id: string, chord: string | null) =>
    onSetOverrides(applyChord(id, chord, overrides));

  const commitCapture = (id: string, chord: string) => {
    if (!isSafeChord(chord)) {
      setUnsafeChord(chord);
      return;
    }
    const other = chordConflict(overrides, chord, id);
    setRecording(false);
    setUnsafeChord(null);
    if (other) setConflict({ chord, targetId: id, otherId: other.id, otherTitle: other.title });
    else setChord(id, chord);
  };

  const replaceConflict = () => {
    if (!conflict) return;
    // Atomic: the displaced command becomes unbound, the RECORDED one (pinned
    // at capture time, never the currently-focused row) takes the chord.
    const next = applyChord(
      conflict.targetId,
      conflict.chord,
      applyChord(conflict.otherId, "", overrides),
    );
    onSetOverrides(next);
    setConflict(null);
  };

  // The confirm swaps the footer's buttons out from under the pointer; keep
  // focus on the search input, which owns the Enter/Esc that answer it.
  const askReset = (ask: boolean) => {
    setConfirmReset(ask);
    inputRef.current?.focus();
  };
  const resetAll = () => {
    onSetOverrides({});
    askReset(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // IME composition owns Enter/arrows
    focusByPointer.current = false;
    if (conflict) {
      if (e.key === "Escape") {
        e.preventDefault();
        setConflict(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        replaceConflict();
      }
      return;
    }
    if (confirmReset) {
      if (e.key === "Escape") {
        e.preventDefault();
        askReset(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        resetAll();
      }
      return;
    }
    const cur = flat[focus];
    if (recording) {
      e.preventDefault();
      if (e.key === "Escape") {
        setRecording(false);
        setUnsafeChord(null);
      } else if (MODIFIERS.has(e.key)) {
        /* wait for a real key */
      } else if (e.key === "Backspace" || e.key === "Delete") {
        setChord(cur.id, "");
        setRecording(false);
        setUnsafeChord(null);
      } else {
        // the base key, so Shift-8 records as Mod-Shift-8 (not "*") and clash
        // detection sees the chord the table spells
        commitCapture(cur.id, baseKeyChord(e) ?? eventChord(e));
      }
      return;
    }
    // Navigation + editing run alongside typing in the search field: ↑↓ (Ctrl-n/p)
    // move, Enter rebinds the selected row; everything else falls through so the
    // input filters. j/k/r can't be bare keys here — they'd type into the query.
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      setFocus((f) => Math.min(flat.length - 1, f + 1));
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      setFocus((f) => Math.max(0, f - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (cur) {
        setUnsafeChord(null);
        setRecording(true);
      }
    } else if ((e.key === "Backspace" || e.key === "Delete") && query === "" && cur && !e.repeat) {
      // With no query to edit, Backspace/Delete unbinds the selected row (reset
      // still lives on the ⟲ button + "Reset all"), keeping quick unbind reachable.
      // Not on auto-repeat: holding Backspace to clear the search must stop at
      // an empty field instead of running on into the selected row.
      e.preventDefault();
      setChord(cur.id, "");
    }
    // otherwise: let the key type into / edit the search query
  };

  return (
    <div className="pal-scrim" onMouseDown={onClose}>
      <div
        ref={panelRef}
        className="pal-panel cheat-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onMouseDown={(e) => e.stopPropagation()}
        // Tab cycles inside the panel instead of walking out to the app, where
        // Esc would no longer reach the search input. A Tab the input already
        // claimed (recording a chord) is left alone.
        onKeyDown={(e) => trapTab(e, panelRef.current)}
      >
        <div className="pal-head">Keyboard shortcuts</div>
        <div className="cheat-search">
          <IconSearch className="cheat-search-glyph" size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            className="cheat-search-input"
            value={query}
            spellCheck={false}
            placeholder="search shortcuts…"
            aria-label="Search shortcuts"
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className="cheat-subhead">
          ↑↓ to move · Enter to change · Backspace to remove · Esc to close
        </div>
        <div className="cheat-list" role="list">
          {groups.length === 0 && <div className="cheat-empty">no shortcuts match “{query}”</div>}
          {groups.map(({ g, rows }) => (
            <div key={g} className="cheat-group">
              <div className="cheat-grouphead">{g}</div>
              {rows.map(({ c, i }) => {
                const recordingThisRow = recording && i === focus;
                const slot = recordingThisRow ? null : slotFor(c, overrides);
                const overridden = c.id in overrides;
                const rowConflict = conflict && c.id === conflict.targetId ? conflict : null;
                const unsafeThisRow = unsafeChord && recordingThisRow ? unsafeChord : null;
                const ariaLabel = unsafeThisRow
                  ? `${c.title}: ${unsafeMessage(unsafeThisRow)}`
                  : rowConflict
                    ? `${c.title}: ${chordLabel(rowConflict.chord)} is used by ${rowConflict.otherTitle}. Enter to replace, Esc to cancel.`
                    : recordingThisRow
                      ? `${c.title}, recording — press a key combination`
                      : `${c.title}, ${slot && slot.kind === "bound" ? "bound to " + slot.label : "no shortcut"}. Enter to change.`;
                return (
                  <div
                    key={c.id}
                    ref={(el) => {
                      rowRefs.current[i] = el;
                    }}
                  >
                    <div
                      role="listitem"
                      aria-label={ariaLabel}
                      className={"cheat-row" + (i === focus ? " is-focus" : "")}
                      onMouseEnter={(e) =>
                        i !== focus && !recording && !conflict && hoverFocus(i, e)
                      }
                      onMouseMove={(e) =>
                        i !== focus && !recording && !conflict && hoverFocus(i, e)
                      }
                      onClick={() => {
                        if (conflict) return; // resolve the banner first (Enter/Esc)
                        setFocus(i);
                        setUnsafeChord(null);
                        setRecording(true);
                        inputRef.current?.focus(); // recording captures keys via the input
                      }}
                    >
                      <span className="cheat-title">
                        {c.title}
                        {vimMode && c.ex?.[0] && <span className="cheat-ex">:{c.ex[0]}</span>}
                      </span>
                      {slot === null ? (
                        <kbd className="cheat-key is-recording" aria-live="polite">
                          Press keys…
                        </kbd>
                      ) : (
                        <kbd
                          className={
                            "cheat-key" + (slot.kind === "bound" ? "" : " is-" + slot.kind)
                          }
                        >
                          {slot.label}
                        </kbd>
                      )}
                      {i === focus && !recording && overridden && (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="cheat-reset"
                          aria-label="reset to default"
                          onClick={(e) => {
                            e.stopPropagation();
                            setChord(c.id, null);
                          }}
                        >
                          ⟲
                        </button>
                      )}
                    </div>
                    {rowConflict && (
                      <div className="cheat-conflict" role="alert">
                        <span>
                          ⚠ {chordLabel(rowConflict.chord)} is used by{" "}
                          <b>{rowConflict.otherTitle}</b>
                        </span>
                        <button
                          type="button"
                          tabIndex={-1}
                          className="cheat-cbtn"
                          onClick={replaceConflict}
                        >
                          <b>Enter</b> replace
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          className="cheat-cbtn"
                          onClick={() => setConflict(null)}
                        >
                          <b>Esc</b> cancel
                        </button>
                      </div>
                    )}
                    {unsafeThisRow && (
                      <div className="cheat-conflict cheat-unsafe" role="alert">
                        ⚠ {unsafeMessage(unsafeThisRow)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="pal-foot cheat-foot">
          {confirmReset ? (
            <span className="cheat-confirm">
              Reset all keys to defaults?{" "}
              <span className="cheat-note">(vim maps in ~/.notesiderc unaffected)</span>{" "}
              <button type="button" tabIndex={-1} className="pal-foot-close" onClick={resetAll}>
                <b>Enter</b> reset
              </button>{" "}
              ·{" "}
              <button
                type="button"
                tabIndex={-1}
                className="pal-foot-close"
                onClick={() => askReset(false)}
              >
                <b>Esc</b> cancel
              </button>
            </span>
          ) : (
            <>
              <button type="button" tabIndex={-1} className="pal-foot-close" onClick={onClose}>
                <b>Esc</b> close
              </button>
              <button
                type="button"
                className="pal-foot-close cheat-resetall"
                onClick={() => askReset(true)}
              >
                Reset all keys
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
