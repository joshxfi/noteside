import { RELEASES, useChangelog } from "../changelog";
import type { ChangelogEntry } from "../changelog";
import { SiteFooter, SiteHeader } from "../chrome";
import { useHead } from "../head";

const fmtDate = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric" }).format(
        new Date(iso),
      )
    : "";

const quietLink = "underline decoration-rule underline-offset-[3px] hover:text-accent";

function Entry({ entry }: { entry: ChangelogEntry }) {
  return (
    <article className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-10 border-t border-rule py-11 max-sm:grid-cols-1 max-sm:gap-3 max-sm:py-9">
      <div className="flex flex-col gap-1 max-sm:flex-row max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-3">
        <h2 className="font-serif text-[2rem] font-medium leading-[1.1] tracking-[-0.02em]">
          {entry.version}
        </h2>
        <time className="text-[14.5px] text-ink-mute" dateTime={entry.date ?? undefined}>
          {fmtDate(entry.date)}
        </time>
        <a
          className={"text-[14px] text-ink-soft max-sm:ml-auto " + quietLink}
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          View on GitHub
        </a>
      </div>
      <div className="max-w-[70ch]">
        {entry.sections.map((section) => (
          <div className="mt-7 first:mt-1" key={section.title}>
            <h3 className="mb-2.5 text-[17px] font-semibold text-ink">{section.title}</h3>
            <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-ink-faint">
              {section.items.map((item) => (
                <li
                  className="text-[16px] leading-[1.6] text-ink-soft text-pretty [overflow-wrap:anywhere]"
                  key={item.commit?.hash ?? item.text}
                >
                  {item.scope && <span className="font-semibold text-ink">{item.scope}: </span>}
                  {item.text}
                  {item.commit && (
                    <>
                      {" "}
                      <a
                        className={"font-mono text-[12.5px] text-ink-mute " + quietLink}
                        href={item.commit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {item.commit.hash}
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </article>
  );
}

export function ChangelogPage() {
  useHead("Changelog · Noteside", "https://noteside.app/changelog");
  const { entries, status } = useChangelog();
  return (
    <>
      <SiteHeader />
      <main className="wrap min-h-[60vh] pt-[72px] pb-24 max-sm:pt-10">
        <div className="mb-12 grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-end gap-14 max-sm:grid-cols-1 max-sm:gap-4">
          <h1 className="font-serif text-[clamp(40px,5.4vw,68px)] font-medium leading-[1.04] tracking-[-0.025em] text-balance">
            What's new in Noteside
            <span className="caret" aria-hidden="true" />
          </h1>
          <p className="pb-2 text-[17px] leading-[1.65] text-ink-soft text-pretty">
            Every release of the desktop app, newest first. The same notes are on{" "}
            <a
              className={"text-accent " + quietLink}
              href={RELEASES}
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub Releases
            </a>
            .
          </p>
        </div>

        {status === "loading" && (
          <p className="py-16 text-center text-[15px] text-ink-mute">Loading releases…</p>
        )}
        {status === "error" && (
          <p className="py-16 text-center text-[15px] text-ink-mute">
            Couldn't load releases.{" "}
            <a className={quietLink} href={RELEASES} target="_blank" rel="noopener noreferrer">
              View them on GitHub
            </a>
            .
          </p>
        )}
        {status === "ready" && (
          <div>
            {entries.map((entry) => (
              <Entry entry={entry} key={entry.version} />
            ))}
          </div>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
