// Shared site chrome (header + footer) used by every landing page (home +
// changelog). In-page section links are absolute `/#…` so they work from any
// page — from /changelog they navigate home and scroll.
import { Link } from "@tanstack/react-router";
import { GITHUB, RELEASES } from "./downloads";
import { LogoMarkSmall, LogoTile, Wordmark } from "./logo";

// The docs site (docs.noteside.app in prod). Override with VITE_DOCS_URL.
export const DOCS = import.meta.env.VITE_DOCS_URL ?? "https://docs.noteside.app";
const AUTHOR = "https://github.com/joshxfi";

const navLink = "whitespace-nowrap text-[15px] text-ink-soft hover:text-accent max-sm:hidden";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 bg-paper/90 backdrop-blur-[10px]">
      <div className="wrap flex h-[76px] items-center gap-7 max-sm:h-16">
        <Link
          className="mr-auto flex items-center gap-[11px] text-ink"
          to="/"
          aria-label="Noteside"
        >
          <LogoTile size={28} />
          <Wordmark className="text-[23px]" />
        </Link>
        <a className={navLink} href={DOCS}>
          Docs
        </a>
        <Link className={navLink} to="/changelog">
          Changelog
        </Link>
        <a className={navLink} href={GITHUB} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        <a className="btn btn-primary btn-sm" href="/#get">
          Download
        </a>
      </div>
    </header>
  );
}

const footLink = "whitespace-nowrap text-ink-soft hover:text-accent";

export function SiteFooter() {
  return (
    <footer className="border-t border-rule">
      <div className="wrap flex flex-wrap items-center gap-x-7 gap-y-5 pt-7 pb-9 text-[14.5px] text-ink-mute">
        <span className="mr-auto flex flex-wrap items-center gap-2 text-ink max-sm:w-full">
          <LogoMarkSmall />
          <Wordmark className="text-[18px]" />
          <span className="ml-1.5 text-ink-mute">Free forever, open source.</span>
        </span>
        <a className={footLink} href={DOCS}>
          Docs
        </a>
        <Link className={footLink} to="/changelog">
          Changelog
        </Link>
        <a className={footLink} href={GITHUB} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        <a className={footLink} href={RELEASES} target="_blank" rel="noopener noreferrer">
          Releases
        </a>
        <span>
          Made by{" "}
          <a
            className="text-accent underline underline-offset-[3px] hover:text-ink"
            href={AUTHOR}
            target="_blank"
            rel="noopener noreferrer"
          >
            Josh Daniel
          </a>
        </span>
      </div>
    </footer>
  );
}
