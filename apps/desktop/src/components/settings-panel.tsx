// settings-panel.tsx — in-app Settings panel (writes to the live config).
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  byIdHelper as byId,
  type Config,
  CONFIG_DEFAULTS,
  EDITOR_FONTS,
  ESC_PRESETS,
  lineWidthLabel,
  stepLineWidth,
  TAB_WIDTH_MAX,
  TAB_WIDTH_MIN,
} from "../settings";
import { previewGradient, SYSTEM_THEME, type Theme, themeById } from "../themes";
import { systemGradient, type ThemeSlot } from "./theme-picker";
import { DOWNLOAD_PAGE, type UpdateCheck } from "../check-update";
import { canSelfUpdate, type InstallState } from "../self-update";
import { openExternal } from "../open-external";
import { useAppVersion } from "../use-app-version";
import { trapTab } from "./focus-trap";

function Pill({
  active,
  onClick,
  children,
  style,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <button
      type="button"
      className={"set-pill" + (active ? " is-on" : "")}
      onClick={onClick}
      style={style}
      tabIndex={-1}
    >
      {children}
    </button>
  );
}

// The panel points aria-activedescendant at the j/k-focused row by this id.
const rowId = (idx: number) => "set-row-" + idx;

function Row({
  idx,
  focus,
  setFocus,
  label,
  hint,
  children,
}: {
  idx: number;
  focus: number;
  setFocus: (n: number) => void;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div
      id={rowId(idx)}
      role="group"
      aria-label={label}
      className={"set-row" + (focus === idx ? " is-focus" : "")}
      onMouseEnter={() => setFocus(idx)}
    >
      <div className="set-rowlabel">
        {label}
        {hint && <span className="set-rowhint">{hint}</span>}
      </div>
      <div className="set-rowctl">{children}</div>
    </div>
  );
}

/** A −/value/+/reset stepper. `step` is the row's own keyboard cycle (which
 *  clamps), so a click and an h/l press always land on the same value. */
function Stepper({
  name,
  value,
  step,
  isDefault,
  reset,
}: {
  /** Lowercase setting name for the buttons' accessible labels. */
  name: string;
  value: string;
  step: (d: number) => void;
  isDefault: boolean;
  reset: () => void;
}) {
  return (
    <div className="set-stepper">
      <button tabIndex={-1} aria-label={"Decrease " + name} onClick={() => step(-1)}>
        −
      </button>
      <span>{value}</span>
      <button tabIndex={-1} aria-label={"Increase " + name} onClick={() => step(1)}>
        +
      </button>
      <button
        tabIndex={-1}
        title="Reset to default"
        aria-label={"Reset " + name}
        disabled={isDefault}
        onClick={reset}
      >
        ⟲
      </button>
    </div>
  );
}

/** The theme rows' control: a preview chip and the theme's name. */
function ThemeButton({
  chip,
  label,
  onClick,
}: {
  chip: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className="set-editfile"
      style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}
      onClick={onClick}
    >
      <span className="thm-chip" aria-hidden="true" style={{ background: chip }} />
      {label}&nbsp;→
    </button>
  );
}

const SlotButton = ({ theme, onClick }: { theme: Theme; onClick: () => void }) => (
  <ThemeButton chip={previewGradient(theme)} label={theme.label} onClick={onClick} />
);

export interface SettingsPanelProps {
  cfg: Config;
  setCfg: (patch: Partial<Config>) => void;
  /** Latest update-check result, owned by App (the boot check runs there). */
  update: UpdateCheck | null;
  /** Force an on-demand re-check; resolves to the fresh result. */
  onCheckUpdate: () => Promise<UpdateCheck>;
  /** In-app install state, owned by App so it survives closing Settings. */
  install: InstallState;
  /** Download and install the update, then relaunch. App ignores a second call
   *  while one runs. */
  onInstallUpdate: () => void;
  onClose: () => void;
  onEditFile: () => void;
  onShortcuts: () => void;
  /** Open the theme picker; with a slot, for the theme System uses in that mode. */
  onPickTheme: (slot?: ThemeSlot) => void;
}

export function SettingsPanel({
  cfg,
  setCfg,
  update,
  onCheckUpdate,
  install,
  onInstallUpdate,
  onClose,
  onEditFile,
  onShortcuts,
  onPickTheme,
}: SettingsPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(0);
  const [customEsc, setCustomEsc] = useState(
    ESC_PRESETS.some((p) => p.value === cfg.escMap) ? "" : cfg.escMap,
  );
  const version = useAppVersion();
  // The About row shows App's boot/auto-check result (`update` — it may have
  // resolved while Settings was closed, or resolve while the panel is open)
  // unless a MANUAL check owns the row: in flight, or when App has no result
  // yet. Derived at render, never synced into state (the manual check runs
  // through App too, so both agree once it settles).
  const [manual, setManual] = useState<{ kind: "idle" | "checking" } | UpdateCheck>({
    kind: "idle",
  });
  const about = manual.kind === "checking" ? manual : (update ?? manual);
  // In-app install: macOS, Windows and the Linux AppImage. A .deb/.rpm install
  // (and the web demo) keeps the download link.
  const [selfUpdate, setSelfUpdate] = useState(false);
  useEffect(() => {
    let live = true;
    void canSelfUpdate().then((ok) => {
      if (live) setSelfUpdate(ok);
    });
    return () => {
      live = false;
    };
  }, []);
  const runInstall = () => {
    if (install.kind !== "working") onInstallUpdate();
  };

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const runCheck = async () => {
    setManual({ kind: "checking" });
    setManual(await onCheckUpdate());
  };
  // The About row's keyboard action: once an update is found it opens the
  // landing's OS-aware download section; otherwise (never checked, up to date,
  // or the last check failed) it runs the check again.
  const onAboutAction = () => {
    if (about.kind === "available") {
      if (selfUpdate && install.kind !== "failed") runInstall();
      else void openExternal(DOWNLOAD_PAGE);
    } else void runCheck();
  };
  const aboutControl = () => {
    switch (about.kind) {
      case "checking":
        return <span className="set-updnote">Checking…</span>;
      case "current":
        return (
          <>
            <span className="set-updnote">You're up to date</span>
            <button
              type="button"
              tabIndex={-1}
              className="set-editfile"
              onClick={() => void runCheck()}
            >
              Check again
            </button>
          </>
        );
      case "available":
        if (selfUpdate && install.kind === "working") {
          const p = install.progress;
          return (
            <span className="set-updnote" role="status">
              {p === null
                ? "Downloading…"
                : p >= 1
                  ? "Installing…"
                  : `Downloading ${Math.round(p * 100)}%`}
            </span>
          );
        }
        if (selfUpdate && install.kind === "failed") {
          // The download page stays one click away when the in-app install
          // can't finish (offline, a blocked download, a failed install).
          return (
            <>
              <span className="set-updnote">Update failed</span>
              <button type="button" tabIndex={-1} className="set-editfile" onClick={runInstall}>
                Try again
              </button>
              <button
                type="button"
                tabIndex={-1}
                className="set-editfile"
                onClick={() => void openExternal(DOWNLOAD_PAGE)}
              >
                Downloads&nbsp;→
              </button>
            </>
          );
        }
        if (selfUpdate) {
          return (
            <>
              <span className="set-updnote">v{about.latest} available</span>
              <button
                type="button"
                tabIndex={-1}
                className="set-editfile set-update"
                onClick={onAboutAction}
              >
                Update and restart
              </button>
            </>
          );
        }
        return (
          <button
            type="button"
            tabIndex={-1}
            className="set-editfile set-update"
            onClick={onAboutAction}
          >
            v{about.latest} available — download&nbsp;→
          </button>
        );
      case "error":
        // Retry is the row's action; the downloads page stays one click away
        // for someone whose network blocks the GitHub API.
        return (
          <>
            <span className="set-updnote">Couldn't check</span>
            <button
              type="button"
              tabIndex={-1}
              className="set-editfile"
              onClick={() => void runCheck()}
            >
              Try again
            </button>
            <button
              type="button"
              tabIndex={-1}
              className="set-editfile"
              onClick={() => void openExternal(DOWNLOAD_PAGE)}
            >
              Downloads&nbsp;→
            </button>
          </>
        );
      default:
        return (
          <button type="button" tabIndex={-1} className="set-editfile" onClick={onAboutAction}>
            Check for updates&nbsp;→
          </button>
        );
    }
  };

  // each row knows how to cycle its value with the keyboard
  const cycleList = (
    list: ReadonlyArray<{ id?: string; value?: string }>,
    cur: string,
    key: keyof Config,
    dir: number,
  ) => {
    const i = Math.max(
      0,
      list.findIndex((x) => (x.id ?? x.value) === cur),
    );
    const next = list[(i + dir + list.length) % list.length];
    setCfg({ [key]: next.id ?? next.value } as Partial<Config>);
  };

  // Each row knows how to cycle its value with the keyboard. The ORDER of the
  // visible list is the rendered order, and every <Row> takes its idx from it,
  // so hiding a row (the vim-only ones when vim is off) keeps j/k in step.
  const cycles = {
    theme: () => onPickTheme(), // opens the live-preview picker
    lightTheme: () => onPickTheme("light"),
    darkTheme: () => onPickTheme("dark"),
    editorFont: (d: number) => cycleList(EDITOR_FONTS, cfg.editorFont, "editorFont", d),
    fontSize: (d: number) => setCfg({ fontSize: Math.max(16, Math.min(28, cfg.fontSize + d)) }),
    uiScale: (d: number) =>
      setCfg({
        uiScale: Math.max(0.9, Math.min(1.3, Math.round((cfg.uiScale + d * 0.05) * 20) / 20)),
      }),
    lineHeight: (d: number) =>
      setCfg({
        lineHeight: Math.max(
          1.4,
          Math.min(2.1, Math.round((cfg.lineHeight + d * 0.05) * 100) / 100),
        ),
      }),
    lineWidth: (d: number) => setCfg({ lineWidth: stepLineWidth(cfg.lineWidth, d) }),
    tabWidth: (d: number) =>
      setCfg({
        tabWidth: Math.max(TAB_WIDTH_MIN, Math.min(TAB_WIDTH_MAX, cfg.tabWidth + d)),
      }),
    spellcheck: () => setCfg({ spellcheck: !cfg.spellcheck }),
    vimMode: () => setCfg({ vimMode: !cfg.vimMode }),
    escMap: () => setCfg({ escMap: cfg.escMap ? "" : customEsc || "jj" }),
    shortcuts: () => onShortcuts(), // opens the keymap editor (cheatsheet)
    autoUpdate: () => setCfg({ autoUpdateCheck: !cfg.autoUpdateCheck }),
    about: onAboutAction, // check for updates / open downloads
  } satisfies Record<string, (d: number) => void>;
  type RowKey = keyof typeof cycles;
  const following = cfg.theme === SYSTEM_THEME;
  const visible: RowKey[] = [
    "theme",
    ...(following ? (["lightTheme", "darkTheme"] as const) : []),
    "editorFont",
    "fontSize",
    "uiScale",
    "lineHeight",
    "lineWidth",
    "tabWidth",
    "spellcheck",
    "vimMode",
    ...(cfg.vimMode ? (["escMap"] as const) : []),
    "shortcuts",
    "autoUpdate",
    "about",
  ];
  const idx = (key: RowKey) => visible.indexOf(key);
  // Clamped at render: the list can shrink under a stale focus index (vim turned
  // off from the config buffer while the panel is open).
  const cur = Math.min(focus, visible.length - 1);
  // j/k scroll the focused row into view; a hover never does, because scrolling
  // under a still pointer would hover (and focus) the next row in turn.
  const keyMoved = useRef(false);
  useEffect(() => {
    if (!keyMoved.current) return;
    keyMoved.current = false;
    document.getElementById(rowId(cur))?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const lightSlot = themeById(cfg.lightTheme);
  const darkSlot = themeById(cfg.darkTheme);
  const themeChip = following
    ? systemGradient(lightSlot, darkSlot)
    : previewGradient(themeById(cfg.theme));
  const themeLabel = following ? "System" : themeById(cfg.theme).label;

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Tab cycles inside the panel (from the custom-keys input too); escaping to
    // the app behind would leave Esc with nothing listening.
    if (trapTab(e, panelRef.current)) return;
    if ((e.target as HTMLElement).tagName === "INPUT") {
      if (e.key === "Escape") {
        e.preventDefault();
        panelRef.current?.focus();
      }
      return;
    }
    const k = e.key;
    if (k === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    // Buttons/selects keep their native Enter/Space behavior. Only the panel
    // itself owns j/k/h/l/arrows and row activation.
    if (e.target !== e.currentTarget) return;
    if (k === "j" || k === "ArrowDown") {
      e.preventDefault();
      keyMoved.current = true;
      setFocus((cur + 1) % visible.length);
    } else if (k === "k" || k === "ArrowUp") {
      e.preventDefault();
      keyMoved.current = true;
      setFocus((cur - 1 + visible.length) % visible.length);
    } else if (k === "l" || k === "ArrowRight" || k === "Enter" || k === " ") {
      e.preventDefault();
      cycles[visible[cur]](1);
    } else if (k === "h" || k === "ArrowLeft") {
      e.preventDefault();
      cycles[visible[cur]](-1);
    }
  };

  return (
    <div className="set-scrim" onMouseDown={onClose}>
      <div
        className="set-panel"
        ref={panelRef}
        tabIndex={0}
        role="dialog"
        aria-modal="true"
        aria-labelledby="set-title"
        aria-activedescendant={rowId(cur)}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="set-head">
          <div>
            <h2 id="set-title">Settings</h2>
            <p>↑↓ to move · ←→ to change · Esc to close</p>
          </div>
          <button className="set-x" onClick={onClose} aria-label="close">
            ×
          </button>
        </header>

        <div className="set-scroll">
          <div className="set-sec">Appearance</div>
          <Row
            idx={idx("theme")}
            focus={cur}
            setFocus={setFocus}
            label="Theme"
            hint={
              following ? "follows your system's light or dark setting" : "preview & pick a palette"
            }
          >
            <ThemeButton chip={themeChip} label={themeLabel} onClick={() => onPickTheme()} />
          </Row>
          {following && (
            <>
              <Row
                idx={idx("lightTheme")}
                focus={cur}
                setFocus={setFocus}
                label="Light theme"
                hint="when your system is light"
              >
                <SlotButton theme={lightSlot} onClick={() => onPickTheme("light")} />
              </Row>
              <Row
                idx={idx("darkTheme")}
                focus={cur}
                setFocus={setFocus}
                label="Dark theme"
                hint="when your system is dark"
              >
                <SlotButton theme={darkSlot} onClick={() => onPickTheme("dark")} />
              </Row>
            </>
          )}

          <div className="set-sec">Typography</div>
          {/* Drawn from the same CSS vars as the editor, so it updates live while
              the scrim blurs the real note. */}
          <p className="set-sample" aria-hidden="true">
            The quick brown fox jumps over the lazy dog.
          </p>
          <Row idx={idx("editorFont")} focus={cur} setFocus={setFocus} label="Editor font">
            <span className="set-selectwrap">
              <select
                className="set-select"
                tabIndex={-1}
                value={cfg.editorFont}
                style={{ fontFamily: byId(EDITOR_FONTS, cfg.editorFont).stack }}
                onChange={(e) => setCfg({ editorFont: e.target.value })}
              >
                {EDITOR_FONTS.map((f) => (
                  <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>
                    {f.label}
                  </option>
                ))}
              </select>
              <span className="set-selectarrow">▾</span>
            </span>
          </Row>
          <Row
            idx={idx("fontSize")}
            focus={cur}
            setFocus={setFocus}
            label="Font size"
            hint="text in your notes"
          >
            <Stepper
              name="font size"
              value={cfg.fontSize + "px"}
              step={cycles.fontSize}
              isDefault={cfg.fontSize === CONFIG_DEFAULTS.fontSize}
              reset={() => setCfg({ fontSize: CONFIG_DEFAULTS.fontSize })}
            />
          </Row>
          <Row
            idx={idx("uiScale")}
            focus={cur}
            setFocus={setFocus}
            label="Interface size"
            hint="scales the app, not the editor"
          >
            <Stepper
              name="interface size"
              value={Math.round(cfg.uiScale * 100) + "%"}
              step={cycles.uiScale}
              isDefault={cfg.uiScale === CONFIG_DEFAULTS.uiScale}
              reset={() => setCfg({ uiScale: CONFIG_DEFAULTS.uiScale })}
            />
          </Row>
          <Row
            idx={idx("lineHeight")}
            focus={cur}
            setFocus={setFocus}
            label="Line height"
            hint="space between lines"
          >
            <Stepper
              name="line height"
              value={cfg.lineHeight.toFixed(2)}
              step={cycles.lineHeight}
              isDefault={cfg.lineHeight === CONFIG_DEFAULTS.lineHeight}
              reset={() => setCfg({ lineHeight: CONFIG_DEFAULTS.lineHeight })}
            />
          </Row>
          <Row
            idx={idx("lineWidth")}
            focus={cur}
            setFocus={setFocus}
            label="Line width"
            hint="how wide the text column gets"
          >
            <Stepper
              name="line width"
              value={lineWidthLabel(cfg.lineWidth)}
              step={cycles.lineWidth}
              isDefault={cfg.lineWidth === CONFIG_DEFAULTS.lineWidth}
              reset={() => setCfg({ lineWidth: CONFIG_DEFAULTS.lineWidth })}
            />
          </Row>
          <Row
            idx={idx("tabWidth")}
            focus={cur}
            setFocus={setFocus}
            label="Tab width"
            hint="spaces Tab inserts"
          >
            <Stepper
              name="tab width"
              value={String(cfg.tabWidth)}
              step={cycles.tabWidth}
              isDefault={cfg.tabWidth === CONFIG_DEFAULTS.tabWidth}
              reset={() => setCfg({ tabWidth: CONFIG_DEFAULTS.tabWidth })}
            />
          </Row>
          <Row
            idx={idx("spellcheck")}
            focus={cur}
            setFocus={setFocus}
            label="Check spelling"
            hint="underlines misspelled words, never in code"
          >
            <button
              type="button"
              tabIndex={-1}
              role="switch"
              aria-checked={cfg.spellcheck}
              aria-label="Check spelling"
              className={"set-switch" + (cfg.spellcheck ? " is-on" : "")}
              onClick={() => setCfg({ spellcheck: !cfg.spellcheck })}
            >
              <span className="set-knob" />
            </button>
          </Row>

          <div className="set-sec">Keys</div>
          <Row
            idx={idx("vimMode")}
            focus={cur}
            setFocus={setFocus}
            label="Vim mode"
            hint="off = type like a normal editor"
          >
            <button
              type="button"
              tabIndex={-1}
              role="switch"
              aria-checked={cfg.vimMode}
              aria-label="Vim mode"
              className={"set-switch" + (cfg.vimMode ? " is-on" : "")}
              onClick={() => setCfg({ vimMode: !cfg.vimMode })}
            >
              <span className="set-knob" />
            </button>
          </Row>
          {cfg.vimMode && (
            <>
              <Row
                idx={idx("escMap")}
                focus={cur}
                setFocus={setFocus}
                label="Exit insert mode with"
                hint="a quick key sequence like jj"
              >
                <div className="set-escwrap">
                  <Pill
                    active={!cfg.escMap}
                    onClick={() => {
                      setCustomEsc("");
                      setCfg({ escMap: "" });
                    }}
                  >
                    Esc
                  </Pill>
                  <input
                    className={"set-custom" + (cfg.escMap ? " is-on" : "")}
                    value={customEsc}
                    placeholder="custom…"
                    maxLength={3}
                    spellCheck={false}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\s/g, "");
                      setCustomEsc(v);
                      setCfg({ escMap: v });
                    }}
                  />
                </div>
              </Row>
              <p className="set-note">
                Type these keys quickly in insert mode to return to normal mode. They won't be added
                to your note.
              </p>
            </>
          )}
          <Row
            idx={idx("shortcuts")}
            focus={cur}
            setFocus={setFocus}
            label="Keyboard shortcuts"
            hint="rebind any chord"
          >
            <button type="button" tabIndex={-1} className="set-editfile" onClick={onShortcuts}>
              Edit keys&nbsp;→
            </button>
          </Row>

          <div className="set-sec">About</div>
          <Row
            idx={idx("autoUpdate")}
            focus={cur}
            setFocus={setFocus}
            label="Check for updates on launch"
            hint="at most once a day; installs only when you click"
          >
            <button
              type="button"
              tabIndex={-1}
              role="switch"
              aria-checked={cfg.autoUpdateCheck}
              aria-label="Check for updates on launch"
              className={"set-switch" + (cfg.autoUpdateCheck ? " is-on" : "")}
              onClick={() => setCfg({ autoUpdateCheck: !cfg.autoUpdateCheck })}
            >
              <span className="set-knob" />
            </button>
          </Row>
          <Row
            idx={idx("about")}
            focus={cur}
            setFocus={setFocus}
            label="Noteside"
            hint={`v${version}`}
          >
            {aboutControl()}
          </Row>
        </div>

        <footer className="set-foot">
          <button className="set-editfile" onClick={onEditFile}>
            Edit&nbsp;<code>~/.notesiderc</code>&nbsp;→
          </button>
          <button className="set-done" onClick={onClose}>
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
