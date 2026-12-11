// Noteside brand guide, direction B, "Plum, sharpened".
// The drawings come from logo.tsx and every swatch paints from tokens.css. The
// hex labels in TOKENS repeat tokens.css, so change both files together.
import { useEffect, useState } from "react";
import { AppIcon, BRACKETS_32, Lockup, Mark, N_32, Tile, Wordmark } from "./logo";

type Token = { name: string; light: string; dark: string; use: string };

const TOKENS: Token[] = [
  { name: "paper", light: "#f8f7f5", dark: "#17141a", use: "Page and editor ground" },
  { name: "paper-2", light: "#ece9e6", dark: "#221d26", use: "Sidebar, raised panels, cards" },
  { name: "paper-3", light: "#dedad6", dark: "#302a35", use: "Hover, code background, inputs" },
  { name: "ink", light: "#1d1a1f", dark: "#efeaf1", use: "Text" },
  { name: "ink-soft", light: "#433d48", dark: "#cbc3cf", use: "Secondary text" },
  {
    name: "ink-mute",
    light: "#5c5561",
    dark: "#a79eac",
    use: "Muted text. Clears 4.5:1 on all three papers.",
  },
  {
    name: "ink-faint",
    light: "#a39ca6",
    dark: "#675e6d",
    use: "Glyphs and decoration only. Never text.",
  },
  { name: "rule", light: "#d6d1cc", dark: "#3b3441", use: "Borders and hairlines" },
  {
    name: "accent",
    light: "#8b2f6a",
    dark: "#e48fc3",
    use: "Plum. Links, primary buttons, the cursor, focus rings.",
  },
  { name: "accent-ink", light: "#ffffff", dark: "#1d1a1f", use: "Text on accent" },
  {
    name: "danger",
    light: "#b9301e",
    dark: "#ec5d50",
    use: "Destructive actions. Not for text on paper-3.",
  },
];

// Measured contrast ratios, from the approved design sheet.
const CONTRAST: { theme: string; rows: [string, string][] }[] = [
  {
    theme: "Light",
    rows: [
      ["ink-mute on paper, paper-2, paper-3", "6.70, 5.93, 5.16"],
      ["ink-soft on paper, paper-2, paper-3", "9.81, 8.68, 7.55"],
      ["accent text on paper, paper-2, paper-3", "7.23, 6.40, 5.57"],
      ["accent-ink on accent", "7.74"],
    ],
  },
  {
    theme: "Dark",
    rows: [
      ["ink-mute on paper, paper-2, paper-3", "7.06, 6.39, 5.39"],
      ["ink-soft on paper, paper-2, paper-3", "10.64, 9.63, 8.12"],
      ["accent text on paper, paper-2, paper-3", "7.83, 7.09, 5.98"],
      ["accent-ink on accent", "7.39"],
    ],
  },
];

const SCALE: { tag: string; className: string; sample: string }[] = [
  { tag: "Display, Newsreader 500, 64", className: "t-display", sample: "A quiet page" },
  { tag: "H1, Newsreader 500, 42", className: "t-h1", sample: "Folders are real directories" },
  { tag: "H2, Newsreader 500, 28", className: "t-h2", sample: "Move a note into a folder" },
  { tag: "H3, Geist 650, 19", className: "t-h3", sample: "Keyboard and mouse" },
  {
    tag: "Body, Geist 400, 17 on 1.65",
    className: "t-body",
    sample:
      "Type Markdown shorthand and it becomes the block. Everything clicks, and everything also has a keystroke.",
  },
  { tag: "Small, Geist 400, 14", className: "t-small", sample: "work/projects · 86 words · Saved" },
  { tag: "Label, Geist 560, 13", className: "t-label", sample: "Free and open source" },
  { tag: "Code, system mono, 14", className: "t-code", sample: "bind Mod-Shift-e focusSidebar" },
];

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return [theme, setTheme] as const;
}

function Section({
  id,
  title,
  lede,
  children,
}: {
  id: string;
  title: string;
  lede?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`}>
      <div className="sec-h">
        <h2 id={`${id}-h`}>{title}</h2>
        {lede ? <p className="lede">{lede}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Defs({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="defs">
      {rows.map(([term, desc]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{desc}</dd>
        </div>
      ))}
    </dl>
  );
}

function ClearSpace() {
  // The master is shifted 1 unit right, so the drawn N and cursor span x 3..29
  // and y 6..26 on the 32 grid. Clear space is 8 units outside that box.
  const s = 5; // px per grid unit in this diagram
  const pad = 8;
  const box = { x: 3, y: 6, w: 26, h: 20 };
  const W = (box.w + pad * 2) * s;
  const H = (box.h + pad * 2) * s;
  return (
    <svg
      width={W}
      height={H}
      viewBox={`${box.x - pad} ${box.y - pad} ${box.w + pad * 2} ${box.h + pad * 2}`}
      aria-label="Clear space diagram: 8 grid units on every side of the drawn mark"
      role="img"
      className="clear"
    >
      <rect
        x={box.x - pad}
        y={box.y - pad}
        width={box.w + pad * 2}
        height={box.h + pad * 2}
        fill="var(--sel)"
      />
      <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="var(--paper)" />
      <g transform="translate(1 0)" style={{ color: "var(--ink)" }}>
        <path fill="currentColor" d={`${N_32} ${BRACKETS_32}`} />
        <rect x="24" y="10" width="4" height="16" rx="1" fill="var(--accent)" />
      </g>
      <rect
        x={box.x}
        y={box.y}
        width={box.w}
        height={box.h}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={0.15}
        strokeDasharray="0.6 0.4"
      />
    </svg>
  );
}

export function BrandGuide() {
  const [theme, setTheme] = useTheme();
  return (
    <div className="wrap">
      <header className="top">
        <div className="top-row">
          <Lockup size={64} />
          <button
            type="button"
            className="btn"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            aria-pressed={theme === "dark"}
          >
            {theme === "light" ? "Show the dark theme" : "Show the light theme"}
          </button>
        </div>
        <p className="label">Brand guide</p>
        <p className="intro">
          Noteside is an offline notes app over plain Markdown files. This page sets out its mark,
          colour, type and voice. The values on it come from two files in apps/brand: src/tokens.css
          holds the colours and font stacks, and src/logo.tsx holds the drawings.
        </p>
        <nav className="toc" aria-label="Sections">
          <a href="#mark">Mark</a>
          <a href="#lockup">Lockup</a>
          <a href="#icon">App icon</a>
          <a href="#colour">Colour</a>
          <a href="#type">Type</a>
          <a href="#voice">Voice</a>
          <a href="#misuse">Misuse</a>
        </nav>
      </header>

      <Section
        id="mark"
        title="The mark"
        lede="A serif N with a plum cursor beside it, drawn on a pixel grid. The stems are hairlines, the diagonal is heavy, and the cursor is 4 by 16 units. Every straight edge lands on a whole pixel at 32 and at 16."
      >
        <div className="grid-mark">
          <figure className="panel panel-2 tall">
            <figcaption>Master at 128 px, with brackets</figcaption>
            <Mark size={128} />
          </figure>
          <div className="stack">
            <figure className="panel" data-theme="light">
              <figcaption>32 and 16 px on paper</figcaption>
              <div className="row">
                <Mark size={32} />
                <Mark size={16} />
              </div>
            </figure>
            <figure className="panel" data-theme="dark">
              <figcaption>32 and 16 px on dark, where the cursor is #e48fc3.</figcaption>
              <div className="row">
                <Mark size={32} />
                <Mark size={16} />
              </div>
            </figure>
          </div>
          <figure className="panel">
            <figcaption>Clear space</figcaption>
            <ClearSpace />
            <p className="note">
              Keep 8 grid units clear around the drawn N and cursor. That is a quarter of the
              mark&apos;s box, so 8 px at a 32 px mark. In the lockup, the tile is the clear space.
            </p>
          </figure>
        </div>

        <h3 className="sub-h">Three drawings, picked by size</h3>
        <Defs
          rows={[
            [
              "48 px and up",
              "The 32-unit master with its five bracket curves, where the serifs meet the stems.",
            ],
            [
              "20 to 47 px",
              "The same master without the brackets, which blur into the stems at this size.",
            ],
            [
              "Under 20 px",
              "The 16-unit drawing. It has its own proportions so each stem stays one pixel wide. 16 px is the smallest size.",
            ],
          ]}
        />
        <p className="note">
          The Mark component in src/logo.tsx makes this choice from its size prop. The N takes the
          text colour and the cursor takes the accent, so the mark follows the theme it sits in.
        </p>
      </Section>

      <Section
        id="lockup"
        title="Lockup and wordmark"
        lede="The lockup is the mark on the app icon's tile, then the wordmark: Noteside in Newsreader 500 at the display optical size, letter-spacing -0.025em. A lockup shows one cursor, never two."
      >
        <div className="grid-2">
          <figure className="panel">
            <figcaption>Lockup at nav size, 32 px tile and 26 px word</figcaption>
            <Lockup size={32} />
          </figure>
          <figure className="panel">
            <figcaption>Lockup at 64 px</figcaption>
            <Lockup size={64} />
          </figure>
          <figure className="panel" data-theme="dark">
            <figcaption>Wordmark alone, cursor trailing</figcaption>
            <Wordmark size={48} />
          </figure>
          <figure className="panel panel-2">
            <figcaption>Wordmark alone at body size</figcaption>
            <Wordmark size={26} />
          </figure>
        </div>
        <p className="note">
          The tile turns the N into an icon. A bare N set before a word that starts with N reads as
          a stutter, and its heavy diagonal outweighs the word. The tile keeps the app icon&apos;s
          colours in both themes, with the 10% white hairline that shows it on dark grounds. The
          mark is 0.72 of the tile, the corners 0.23, the word 0.8125 and the gap 0.4. Next to the
          mark, the wordmark drops its own cursor because the mark already has one.
        </p>
      </Section>

      <Section
        id="icon"
        title="App icon"
        lede="A #1d1a1f rounded square with the bracketed master at 5 times its grid. The N is #f8f7f5 and the cursor is the dark-theme plum, #e48fc3. The colours are fixed and do not follow the theme."
      >
        <div className="grid-icon">
          <figure className="panel panel-2">
            <figcaption>256 px grid</figcaption>
            <AppIcon size={256} />
          </figure>
          <div className="stack">
            <figure className="panel">
              <figcaption>Touch icon, 180 px, full bleed</figcaption>
              <img src="/apple-touch-icon.png" alt="" width={90} height={90} className="touch" />
            </figure>
            <figure className="panel">
              <figcaption>Favicon at 64, 32 and 16 px</figcaption>
              <div className="row">
                <img src="/favicon.png" alt="" width={64} height={64} />
                <img src="/favicon.png" alt="" width={32} height={32} />
                <img src="/favicon.png" alt="" width={16} height={16} />
              </div>
            </figure>
          </div>
        </div>
        <Defs
          rows={[
            [
              "Desktop bundle",
              "A 1024 px canvas with an 824 px tile centred in it, 100 px clear on every side. That is the macOS icon grid. The tile has a 10% white inner hairline so it keeps its edge on a dark Dock. tauri icon builds every platform size from src-tauri/app-icon.png.",
            ],
            [
              "Touch icon",
              "180 px, square and opaque. iOS applies its own corner mask and fills transparent pixels with black, so the file has neither.",
            ],
            [
              "Favicon",
              "64 px. The 16-unit drawing at 4 times, on a paper tile with transparent corners, so every edge stays sharp at 16 and 32 px. The paper tile keeps the ink N visible on dark tab strips.",
            ],
            [
              "Source",
              "apps/desktop/scripts/mark.html draws all three. Its header has the render commands.",
            ],
          ]}
        />
      </Section>

      <Section
        id="colour"
        title="Colour"
        lede="A barely warm white, an ink with a trace of plum, and a deep plum accent. The dark theme is aubergine. Shadows and hover tints mix from these tokens instead of adding hues."
      >
        <div className="table-wrap">
          <table className="tokens">
            <thead>
              <tr>
                <th scope="col">Token</th>
                <th scope="col">Light</th>
                <th scope="col">Dark</th>
                <th scope="col">Use</th>
              </tr>
            </thead>
            <tbody>
              {TOKENS.map((t) => (
                <tr key={t.name}>
                  <th scope="row">
                    <code>--{t.name}</code>
                  </th>
                  <td>
                    <span className="hex">
                      <i data-theme="light" style={{ background: `var(--${t.name})` }} />
                      {t.light}
                    </span>
                  </td>
                  <td>
                    <span className="hex">
                      <i data-theme="dark" style={{ background: `var(--${t.name})` }} />
                      {t.dark}
                    </span>
                  </td>
                  <td>{t.use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="sub-h">Contrast</h3>
        <div className="grid-2 contrast">
          {CONTRAST.map((c) => (
            <div key={c.theme}>
              <p className="defs-title">{c.theme}</p>
              <Defs rows={c.rows.map(([k, v]) => [k, `${v} to 1`])} />
            </div>
          ))}
        </div>
        <p className="note">
          Every pairing above clears WCAG AA, 4.5 to 1. Danger and accent differ in lightness as
          well as hue. Their OKLab L is 0.521 and 0.459 in the light theme, and 0.661 and 0.753 in
          the dark theme. On light grounds, shadows tint with the ink colour, rgba(29, 26, 31), at
          low opacity.
        </p>
      </Section>

      <Section
        id="type"
        title="Type"
        lede="Newsreader sets display text, headings and the wordmark. Geist sets everything you read and click. Code uses the system monospace font."
      >
        <div className="grid-3">
          <div className="face">
            <p className="face-name serif">Newsreader</p>
            <p className="face-sample serif">Aa Gg 0123</p>
            <p className="note">
              Display text, headings, the wordmark and the editor&apos;s writing surface. Weights
              400 to 600. Display sizes use 500 with letter-spacing near -0.02em. Optical sizes on.
            </p>
          </div>
          <div className="face">
            <p className="face-name">Geist</p>
            <p className="face-sample">Aa Gg 0123</p>
            <p className="note">
              Interface, body copy, buttons, labels, navigation, tables and docs prose. Variable
              weight 100 to 900. The sites load it from Google Fonts; the desktop app bundles it.
            </p>
          </div>
          <div className="face">
            <p className="face-name mono">System mono</p>
            <p className="face-sample mono">Aa Gg 0123</p>
            <p className="note">
              Code blocks, inline code and keycaps only. Nothing is loaded: ui-monospace, SF Mono,
              Menlo, Consolas.
            </p>
          </div>
        </div>

        <h3 className="sub-h">Scale</h3>
        <div className="scale">
          {SCALE.map((s) => (
            <div className="scale-row" key={s.tag}>
              <span className="scale-tag">{s.tag}</span>
              <span className={s.className}>{s.sample}</span>
            </div>
          ))}
        </div>

        <h3 className="sub-h">Rules</h3>
        <ul className="rules">
          <li>Labels and eyebrows are sentence case in Geist, like the labels on this page.</li>
          <li>No uppercase letter-spaced labels, and no monospace labels.</li>
          <li>Body text is 16 or 17 px with a line height near 1.6.</li>
          <li>A line of prose holds at most about 70 characters.</li>
        </ul>
      </Section>

      <Section
        id="voice"
        title="Voice"
        lede="Noteside is notes for everyone. The mouse and the keyboard are equal, and vim mode is an option you turn on, so it never leads."
      >
        <ul className="rules">
          <li>
            Say what the app does for the person writing. It works offline, it saves Markdown files
            to a folder you pick, and its folders are real directories.
          </li>
          <li>Mention the mouse and the keyboard together. Every command has both.</li>
          <li>Write plain, specific sentences. Name the thing and give the number.</li>
          <li>No slogans, no dash asides, and sentence case for headings.</li>
        </ul>
        <div className="voice">
          <div className="voice-head">Write</div>
          <div className="voice-head">Instead of</div>
          <p>Every command works with the mouse and with the keyboard.</p>
          <p className="avoid">A keyboard-first notebook for power users.</p>
          <p>Your notes are Markdown files in a folder you choose.</p>
          <p className="avoid">Own your knowledge, forever.</p>
          <p>Moving a note to another folder moves the file on disk.</p>
          <p className="avoid">Seamless organisation that just works.</p>
        </div>
      </Section>

      <Section
        id="misuse"
        title="Misuse"
        lede="Don't do any of these with the mark or the wordmark."
      >
        <div className="grid-3">
          <figure className="panel">
            <figcaption>Don&apos;t recolour the cursor</figcaption>
            <span style={{ "--accent": "#2f7d5b" } as React.CSSProperties}>
              <Mark size={64} />
            </span>
            <p className="note">
              It is #8b2f6a on light grounds and #e48fc3 on dark ones. Nothing else.
            </p>
          </figure>
          <figure className="panel">
            <figcaption>Don&apos;t set the name in Geist</figcaption>
            <span className="wrong-word">Noteside</span>
            <p className="note">The wordmark is always Newsreader 500.</p>
          </figure>
          <figure className="panel">
            <figcaption>Don&apos;t show two cursors</figcaption>
            <span className="lockup" style={{ gap: 13 }}>
              <Tile size={32} />
              <Wordmark size={26} />
            </span>
            <p className="note">Next to the mark, the wordmark has no cursor.</p>
          </figure>
        </div>
        <ul className="rules">
          <li>Don&apos;t stretch, rotate or outline the mark, and don&apos;t add shadows.</li>
          <li>Don&apos;t place the mark on the accent colour or on a photo.</li>
          <li>Don&apos;t set the bare mark beside the wordmark. The lockup puts it on its tile.</li>
          <li>Don&apos;t scale the 16-unit drawing above 20 px.</li>
          <li>Don&apos;t use the bracketed master below 48 px.</li>
        </ul>
      </Section>

      <footer>
        <span>Noteside brand guide. Internal reference, not deployed.</span>
        <span>Newsreader and Geist are both under the SIL Open Font License.</span>
      </footer>
    </div>
  );
}
