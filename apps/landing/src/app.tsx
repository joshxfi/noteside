import { useEffect } from "react";
import type { ReactNode } from "react";
import { useDownloads } from "./downloads";
import type { Cta, Downloads } from "./downloads";
import { SiteFooter, SiteHeader } from "./chrome";
import { useHead } from "./head";

// Direct file downloads save in place; page links open in a new tab.
const linkProps = (c: Cta) =>
  c.download ? { rel: "noopener" } : { target: "_blank", rel: "noopener noreferrer" };

// The live demo embeds the desktop app's web build. In dev, point at the
// desktop Vite server (started by `turbo dev`); in prod, at /demo, populated by
// `pnpm demo:build`. Override with VITE_DEMO_URL.
const DEMO_URL =
  import.meta.env.VITE_DEMO_URL ??
  (import.meta.env.DEV ? "http://localhost:1420/?embed=1" : "demo/index.html?embed=1");

// Adds `.in` to every `.reveal` element as it scrolls into view.
function useScrollReveal() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

/* ── icons (stroke icons on a 24 grid; colour comes from currentColor) ── */

function DownloadIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      aria-hidden="true"
    >
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}

function FolderIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--accent)"
      strokeWidth="2"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      aria-hidden="true"
      className="mr-[5px] inline align-[-1px]"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function TrafficLights({ size = 12 }: { size?: number }) {
  return (
    <>
      {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
        <span
          key={c}
          className="flex-none rounded-full"
          style={{ width: size, height: size, background: c }}
        />
      ))}
    </>
  );
}

/* ── shared type ── */

const sectionH2 =
  "font-serif font-medium text-[clamp(32px,3.6vw,46px)] leading-[1.08] tracking-[-0.02em] text-balance";
const lede = "text-[17px] leading-[1.65] text-ink-soft text-pretty";

/* ── hero ── */

function Hero({ dl }: { dl: ReturnType<typeof useDownloads> }) {
  return (
    <section className="wrap grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-end gap-14 pt-[72px] pb-14 max-sm:grid-cols-1 max-sm:gap-6 max-sm:pt-10 max-sm:pb-10">
      <h1 className="max-w-[13ch] font-serif text-[clamp(44px,6.4vw,86px)] font-medium leading-[1.02] tracking-[-0.028em]">
        A quiet page that keeps up with your hands.
        <span className="caret" aria-hidden="true" />
      </h1>
      <div className="pb-2" id="get">
        <p className="mb-[26px] text-[19px] leading-[1.6] text-ink-soft text-pretty max-sm:text-[17px]">
          An offline notes app that saves plain Markdown files. Write in blocks, and reach every
          command with the mouse or the keyboard, whichever hand is already there.
        </p>
        <div className="mb-4 flex flex-wrap gap-2.5">
          <a className="btn btn-primary" href={dl.primary.href} {...linkProps(dl.primary)}>
            <DownloadIcon />
            {dl.primary.label}
          </a>
          <a className="btn btn-ghost max-sm:hidden" href="#demo">
            Try the live demo
          </a>
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[14px] text-ink-mute">
          <span>Free · open source ·</span>
          {dl.platforms.map((p, i) => (
            <span key={p.os}>
              <a
                className={
                  "underline decoration-rule underline-offset-[3px] hover:text-accent hover:decoration-accent " +
                  (p.os === dl.os ? "font-semibold text-ink" : "")
                }
                href={p.href}
                {...linkProps(p)}
              >
                {p.label}
              </a>
              {i < dl.platforms.length - 1 ? "," : null}
            </span>
          ))}
          {dl.version ? (
            <>
              <span aria-hidden="true">·</span>
              <a
                className="underline decoration-rule underline-offset-[3px] hover:text-accent hover:decoration-accent"
                href={dl.allDownloads.href}
                title={dl.allDownloads.label}
                {...linkProps(dl.allDownloads)}
              >
                {dl.version}
              </a>
            </>
          ) : null}
        </p>
      </div>
    </section>
  );
}

/* ── the product picture: the live app on wide screens, a drawing on phones ── */

// The drawn editor column of the app window, shown where the iframe is hidden.
function AppSketch() {
  return (
    <div
      className="overflow-hidden rounded-[14px] border border-frame bg-paper shadow-[var(--shadow)]"
      aria-hidden="true"
    >
      <div className="flex h-[42px] items-center gap-2 border-b border-rule px-4 text-[13px] text-ink-mute">
        <TrafficLights size={10} />
        <span className="ml-2 truncate">
          work/projects / <span className="text-ink">Release checklist</span>
        </span>
      </div>
      <div className="px-5 pt-7 pb-6">
        <div className="mb-2.5 font-serif text-[30px] font-medium leading-[1.1] tracking-[-0.02em]">
          Release checklist
        </div>
        <p className="mb-4 text-[16px] leading-[1.65] text-ink-soft">
          Ship on Thursday. Everything below has to be ticked first.
        </p>
        <div className="mb-5 flex flex-col gap-1.5 text-[16px] leading-[1.5]">
          <div className="flex items-center gap-2.5">
            <span className="flex size-[15px] flex-none items-center justify-center rounded-[4px] bg-accent text-accent-ink">
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.4"
              >
                <path d="M5 12l5 5 9-10" />
              </svg>
            </span>
            <span className="text-ink-mute line-through">Bump the version in every manifest</span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="size-[15px] flex-none rounded-[4px] border-[1.5px] border-ink-faint" />
            Sign and notarize the macOS build
          </div>
          <div className="flex items-center gap-2.5">
            <span className="size-[15px] flex-none rounded-[4px] border-[1.5px] border-ink-faint" />
            Smoke-test on Windows and Linux
          </div>
        </div>
        <div className="overflow-hidden rounded-lg border border-rule text-[14.5px]">
          {[
            ["Platform", "Owner", "Status"],
            ["macOS", "Josh", "Signing"],
            ["Linux", "CI", "Ready"],
          ].map((row, i) => (
            <div
              key={row[0]}
              className={
                "grid grid-cols-3 " +
                (i === 0 ? "bg-paper-2 font-semibold" : "border-t border-rule")
              }
            >
              {row.map((c) => (
                <span key={c} className="px-3 py-[7px]">
                  {c}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex h-7 items-center justify-end border-t border-rule px-4 text-[12.5px] text-ink-mute">
        38 words · Saved
      </div>
    </div>
  );
}

function Showcase() {
  return (
    <section id="demo" className="wrap pb-[110px] max-sm:pb-20">
      <div className="reveal max-sm:hidden">
        <div className="relative aspect-[1120/740] overflow-hidden rounded-[14px] border border-frame bg-paper-2 shadow-[var(--shadow)]">
          <iframe
            className="absolute inset-0 block h-full w-full border-0"
            src={DEMO_URL}
            title="Noteside, running live"
            loading="lazy"
          />
        </div>
        <p className="mt-5 text-center text-[14.5px] text-ink-mute">
          This is the real app, running in your browser. Click around, or press{" "}
          <kbd className="kbd kbd-sm">⌘⇧P</kbd> for every command and{" "}
          <kbd className="kbd kbd-sm">⌘P</kbd> to open any note.
        </p>
      </div>
      <div className="sm:hidden">
        <AppSketch />
        <p className="mt-4 text-[14.5px] leading-[1.6] text-ink-mute">
          Noteside runs on macOS, Windows and Linux. Open this page on a computer to try the live
          demo.
        </p>
      </div>
    </section>
  );
}

/* ── six things ── */

interface Feature {
  h: string;
  body: ReactNode;
}

const SWATCHES = ["#f8f7f5", "#17141a", "#8b2f6a", "#2e3440", "#fdf6e3", "#282828"];

const FEATURES: Feature[] = [
  {
    h: "Blocks you edit in place",
    body: (
      <p>
        Headings, tables, task lists, callouts, highlighted code, KaTeX math. Type Markdown
        shorthand and it becomes the block. Press <kbd className="kbd kbd-sm">/</kbd> for the rest.
      </p>
    ),
  },
  {
    h: "Mouse and keyboard, both first-class",
    body: (
      <p>
        Everything clicks. Everything also has a keystroke: ⌘ shortcuts, a command palette, jump to
        any note, find and replace, and an optional vim mode. Rebind any shortcut from the
        cheatsheet.
      </p>
    ),
  },
  {
    h: "Real folders",
    body: (
      <p>
        Notes live in real subdirectories, shown as collapsible groups in the sidebar. Drag a note
        onto a folder to move it.
      </p>
    ),
  },
  {
    h: "Fast where it counts",
    body: (
      <div className="flex items-center gap-5 max-sm:items-start">
        <span className="flex-none font-serif text-[54px] font-medium leading-none tracking-[-0.03em] text-accent max-sm:text-[44px]">
          1 ms
        </span>
        <p>
          Fuzzy search across 50,000 notes takes about a millisecond. A Rust core draws through your
          OS's own webview, and the app ships as a small binary.
        </p>
      </div>
    ),
  },
  {
    h: "Offline and local-first",
    body: (
      <p>
        No account, no sync, no cloud. Close the lid and your words are still where the cursor left
        them.
      </p>
    ),
  },
  {
    h: "Themes",
    body: (
      <>
        <p className="mb-3">Light, dark, or follow the system, plus about fifty base16 schemes.</p>
        <div className="flex gap-1.5" aria-hidden="true">
          {SWATCHES.map((c) => (
            <span
              key={c}
              className={"size-[22px] rounded-full shadow-[inset_0_0_0_1px_var(--rule)]"}
              style={{ background: c }}
            />
          ))}
        </div>
      </>
    ),
  },
];

function Features() {
  return (
    <section
      id="features"
      className="wrap grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-16 pb-[110px] max-sm:grid-cols-1 max-sm:gap-6 max-sm:pb-20"
    >
      <div className="reveal">
        <h2 className={sectionH2 + " mb-4"}>Six things it does well.</h2>
        <p className={lede + " max-w-[30ch]"}>
          No feature you have to sign in for. No feature that waits on a server.
        </p>
      </div>
      <div className="reveal border-b border-rule">
        {FEATURES.map((f, i) => (
          <div
            key={f.h}
            className="grid grid-cols-[48px_minmax(0,0.8fr)_minmax(0,1.4fr)] gap-6 border-t border-rule py-[26px] max-sm:grid-cols-[32px_minmax(0,1fr)] max-sm:gap-x-3 max-sm:gap-y-2"
          >
            <span className="font-serif text-[26px] italic leading-none text-accent">{i + 1}</span>
            <h3 className="text-[19px] font-[650] leading-[1.35]">{f.h}</h3>
            <div className="text-[16px] leading-[1.65] text-ink-soft text-pretty max-sm:col-start-2">
              {f.body}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── mouse or keyboard ── */

function MouseCard() {
  return (
    <div className="rounded-2xl border border-rule bg-paper p-6 max-sm:p-5">
      <h3 className="mb-[18px] text-[15px] font-semibold">
        With the mouse{" "}
        <span className="font-normal text-ink-mute">· drag the note onto the folder</span>
      </h3>
      <div
        className="relative h-[200px] rounded-[10px] bg-paper-2 p-2.5 text-[14px]"
        aria-hidden="true"
      >
        <div className="flex items-center gap-2 rounded-lg bg-paper px-2.5 py-2 font-[560] text-accent shadow-[inset_0_0_0_2px_var(--accent)]">
          <FolderIcon size={15} />
          work/projects
        </div>
        <div className="py-2 pr-2.5 pl-[33px] text-ink-soft">Q1 planning</div>
        <div className="mx-2.5 my-1.5 h-px bg-rule" />
        <div className="px-2.5 py-2 text-ink-mute">Ideas</div>
        <div className="rounded-lg border border-dashed border-ink-faint px-2.5 py-[7px] text-ink-mute">
          Release checklist
        </div>
        <div className="absolute top-6 left-[44%] -rotate-2 whitespace-nowrap rounded-lg bg-paper px-3.5 py-2 font-semibold shadow-[0_12px_28px_-10px_var(--shadow-tint)] max-sm:left-[30%]">
          Release checklist
          <svg width="20" height="22" viewBox="0 0 20 22" className="absolute -right-3 -bottom-3.5">
            <path
              d="M2 2l14 9-6.5 1.2L13 19l-2.6 1.2-3.4-6.8L2 17z"
              fill="var(--ink)"
              stroke="var(--paper)"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>
      <div
        className="mt-3.5 flex items-center justify-between gap-3 rounded-[10px] border border-rule px-3 py-2.5 text-[14px]"
        aria-hidden="true"
      >
        <span>Move “Release checklist” to work/projects?</span>
        <span className="flex flex-none gap-1.5">
          <span className="rounded-[7px] px-2.5 py-[5px] shadow-[inset_0_0_0_1px_var(--rule)] max-sm:hidden">
            Cancel
          </span>
          <span className="rounded-[7px] bg-accent px-3 py-[5px] font-semibold text-accent-ink">
            Move
          </span>
        </span>
      </div>
    </div>
  );
}

function KeyboardCard() {
  return (
    <div className="rounded-2xl border border-rule bg-paper p-6 max-sm:p-5">
      <h3 className="mb-[18px] flex flex-wrap items-center gap-2 text-[15px] font-semibold">
        With the keyboard <kbd className="kbd">⌘</kbd>
        <kbd className="kbd">⇧</kbd>
        <kbd className="kbd">P</kbd>
      </h3>
      <div
        className="h-[200px] overflow-hidden rounded-[10px] border border-rule shadow-[0_16px_40px_-24px_var(--shadow-tint)]"
        aria-hidden="true"
      >
        <div className="flex items-center gap-2 border-b border-rule px-3.5 py-3 text-[15px]">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--ink-mute)"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          move
          <span className="-ml-1.5 inline-block h-[18px] w-0.5 bg-accent" />
        </div>
        <div className="p-1.5 text-[14px]">
          <div className="flex justify-between gap-3 rounded-[7px] bg-paper-3 px-2.5 py-[9px]">
            <span className="font-semibold">
              <span className="text-accent">Move</span> to folder…
            </span>
            <span className="text-ink-mute">Note · :mv</span>
          </div>
          <div className="flex justify-between gap-3 px-2.5 py-[9px]">
            <span>
              <span className="text-accent">Move</span> block up
            </span>
            <span className="text-ink-mute">⌘⇧↑</span>
          </div>
          <div className="flex justify-between gap-3 px-2.5 py-[9px]">
            <span>
              <span className="text-accent">Move</span> block down
            </span>
            <span className="text-ink-mute">⌘⇧↓</span>
          </div>
        </div>
      </div>
      <p className="mt-3.5 flex flex-wrap items-center gap-2 py-[11px] text-[14px] text-ink-soft">
        Press <kbd className="kbd">↵</kbd> and pick the folder. In vim mode,
        <code className="rounded-[5px] bg-paper-3 px-1.5 py-0.5 font-mono text-ink">:mv</code> does
        the same.
      </p>
    </div>
  );
}

function MouseOrKeyboard() {
  return (
    <section id="keys" className="bg-paper-2 py-24 max-sm:py-16">
      <div className="wrap">
        <div className="reveal">
          <h2 className={sectionH2 + " mb-3"}>Mouse or keyboard. Same result.</h2>
          <p className={lede + " mb-10 max-w-[56ch]"}>
            Every command works both ways. Here is one of them, moving a note into a folder, done
            twice.
          </p>
        </div>
        <div className="reveal grid grid-cols-2 gap-6 max-sm:grid-cols-1 max-sm:gap-4">
          <MouseCard />
          <KeyboardCard />
        </div>
      </div>
    </section>
  );
}

/* ── your notes are files ── */

const fileRow =
  "grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 px-3.5 py-1.5 text-[13.5px] max-sm:grid-cols-[minmax(0,1fr)_auto]";

interface FileEntry {
  name: string;
  depth: number;
  date: string;
  folder?: boolean;
  selected?: boolean;
}

const FILES: FileEntry[] = [
  { name: "journal", depth: 0, date: "Dec 7", folder: true },
  { name: "reading-list.md", depth: 1, date: "Dec 2" },
  { name: "sunday-walk.md", depth: 1, date: "Dec 7" },
  { name: "work", depth: 0, date: "Today", folder: true },
  { name: "projects", depth: 1, date: "Today", folder: true },
  { name: "q1-planning.md", depth: 2, date: "Nov 28" },
  { name: "release-checklist.md", depth: 2, date: "Today", selected: true },
  { name: "groceries.md", depth: 0, date: "Dec 10" },
  { name: "ideas.md", depth: 0, date: "Dec 9" },
];

function FileListing() {
  return (
    <div
      className="overflow-hidden rounded-xl border border-rule bg-paper pb-2"
      role="img"
      aria-label="A file manager showing the notes folder: journal and work/projects subfolders with Markdown files inside."
    >
      <div className="flex items-center gap-[7px] border-b border-rule bg-paper-2 px-3.5 py-2.5 text-[13.5px]">
        <TrafficLights size={10} />
        <span className="ml-2.5 font-semibold text-ink">notes</span>
      </div>
      <div className={fileRow + " border-b border-rule text-[12.5px] text-ink-mute"}>
        <span>Name</span>
        <span>Date modified</span>
        <span className="max-sm:hidden">Kind</span>
      </div>
      {FILES.map((f) => (
        <div
          key={f.name}
          className={
            fileRow + (f.selected ? " mx-1.5 rounded-md bg-accent px-2! text-accent-ink" : "")
          }
        >
          <span className="truncate" style={{ paddingLeft: f.depth * 28 }}>
            {f.folder ? <ChevronIcon /> : null}
            {f.name}
          </span>
          <span className={f.selected ? "" : "text-ink-mute"}>{f.date}</span>
          <span className={"max-sm:hidden " + (f.selected ? "" : "text-ink-mute")}>
            {f.folder ? "Folder" : "Markdown"}
          </span>
        </div>
      ))}
    </div>
  );
}

function Files() {
  return (
    <section className="wrap py-[110px] max-sm:py-20">
      <div className="reveal mb-10 grid grid-cols-2 items-end gap-6 max-sm:grid-cols-1 max-sm:gap-4">
        <h2 className={sectionH2}>Your notes are files.</h2>
        <p className={lede}>
          The sidebar is the shape on disk. Grep them, back them up, open them in any editor. There
          is no database to export from, and the notes outlive the app.
        </p>
      </div>
      <div className="reveal grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-6 max-sm:grid-cols-1 max-sm:gap-4">
        <FileListing />
        <div className="overflow-hidden rounded-xl border border-rule bg-paper-2">
          <div className="border-b border-rule px-4 py-2.5 text-[13.5px] text-ink-mute">
            release-checklist.md, opened in any text editor
          </div>
          <pre className="m-0 px-[18px] py-4 font-mono text-[13.5px] leading-[1.7] whitespace-pre-wrap text-ink">
            <span className="text-accent"># Release checklist</span>
            {`

Ship on Thursday. Everything below has
to be ticked first.

- [x] Bump the version in every manifest
- [ ] Sign and notarize the macOS build
- [ ] Smoke-test on Windows and Linux`}
          </pre>
        </div>
      </div>
    </section>
  );
}

/* ── closing call to action (always on the dark palette) ── */

function ClosingCta({ dl }: { dl: Downloads }) {
  return (
    <section className="wrap pb-24 max-sm:pb-16">
      <div
        data-theme="dark"
        className="reveal grid grid-cols-2 items-end gap-6 rounded-[20px] border border-rule bg-paper p-14 text-ink max-sm:grid-cols-1 max-sm:px-6 max-sm:py-8"
      >
        <h2 className="font-serif text-[clamp(34px,4.4vw,58px)] font-medium leading-[1.04] tracking-[-0.025em] text-balance">
          Start with an empty page.
          <span className="caret" aria-hidden="true" />
        </h2>
        <div>
          <p className="mb-[22px] text-[17px] leading-[1.6] text-ink-soft text-pretty">
            Free forever and open source. Point it at a folder of notes and start typing.
          </p>
          <div className="flex flex-wrap items-center gap-[18px]">
            <a className="btn btn-primary" href={dl.primary.href} {...linkProps(dl.primary)}>
              <DownloadIcon />
              {dl.primary.label}
            </a>
            <a
              className="text-[15px] text-ink underline underline-offset-[3px] hover:text-accent"
              href={dl.allDownloads.href}
              {...linkProps(dl.allDownloads)}
            >
              Other platforms
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function App() {
  useHead("Noteside · fast, minimalist notes", "https://noteside.app/");
  const dl = useDownloads();
  useScrollReveal();
  return (
    <>
      <SiteHeader />
      <main id="top">
        <Hero dl={dl} />
        <Showcase />
        <Features />
        <MouseOrKeyboard />
        <Files />
        <ClosingCta dl={dl} />
      </main>
      <SiteFooter />
    </>
  );
}
