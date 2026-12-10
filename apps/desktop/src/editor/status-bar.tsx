// status-bar.tsx — the editor's bottom bar, shared by the block editor and the
// plain-text config buffer so the .av-status DOM contract lives in one place.
// line:col reads as block:offset in the block editor (the unit changed with the
// engine); pct is position over blocks.
import { chordLabel } from "./commands";

export interface EditorStat {
  words: number;
  line: number;
  col: number;
  pct: string;
  dirty: boolean;
}

export function StatusBar(props: {
  modeClass: string;
  modeLabel: string;
  /** vim showcmd — the pending count/operator; empty when idle. */
  pendingLabel?: string;
  fileLabel: string;
  stat: EditorStat;
  onSave: () => void;
}) {
  const { stat } = props;
  // Without vim there is only one mode, so a label would say nothing.
  const showMode = props.modeClass !== "mode-text" && props.modeLabel !== "";
  return (
    <div className="av-status">
      {showMode && <div className={"av-mode " + props.modeClass}>{props.modeLabel}</div>}
      {props.pendingLabel ? <div className="av-showcmd">{props.pendingLabel}</div> : null}
      <div className="av-file">
        {/* the name truncates; the [+] chip beside it never does */}
        <span className="av-file-name" title={props.fileLabel}>
          {props.fileLabel}
        </span>
        {stat.dirty && (
          <button
            type="button"
            className="av-dirty"
            title={`unsaved — click to save (${chordLabel("Mod-s")})`}
            onMouseDown={(e) => e.preventDefault()} // keep the editor focused (Chromium focuses buttons on click)
            onClick={props.onSave}
          >
            [+]
          </button>
        )}
      </div>
      <div className="av-spacer" />
      <div className="av-stat">
        {stat.words} {stat.words === 1 ? "word" : "words"}
      </div>
      <div className="av-stat">
        {stat.line}:{stat.col}
      </div>
      <div className="av-stat av-pct">{stat.pct}</div>
    </div>
  );
}
