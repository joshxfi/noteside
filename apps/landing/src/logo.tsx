// Noteside logo primitives (see the brand sheet). The mark is a serif "N" drawn
// on a pixel grid with the plum block cursor beside it; the N takes
// `currentColor` and the cursor takes `--accent`, so both follow the theme.

/** The 32-unit mark. Below ~48px the serif brackets drop out, so this is the
 *  plain N + cursor; pass `brackets` for large renderings. */
export function LogoMark({ size = 28, brackets = false }: { size?: number; brackets?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="flex-none">
      <g transform="translate(1 0)">
        {/* One path, so the brackets join the stems without antialiasing seams. */}
        <path
          fill="currentColor"
          d={
            brackets
              ? `M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z M4 21.5Q4 24 2 24L4 24Z M6 21.5Q6 24 8 24L6 24Z M4 10.5Q4 8 2 8L4 8Z M18 10.5Q18 8 16 8L18 8Z M20 10.5Q20 8 22 8L20 8Z`
              : "M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z"
          }
        />
        <rect x="24" y="10" width="4" height="16" rx="1" fill="var(--accent)" />
      </g>
    </svg>
  );
}

/** The lockup's mark: the 32-unit drawing on the app icon's tile, so beside the
 *  word it reads as an icon rather than a first letter. The tile keeps the
 *  icon's fixed colours in both themes; the inner hairline shows it on dark.
 *  The mark is 0.72 of the tile and the corners 0.23. */
export function LogoTile({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex flex-none items-center justify-center bg-[#1d1a1f] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]"
      style={{ width: size, height: size, borderRadius: size * 0.23 }}
    >
      <svg width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} viewBox="0 0 32 32">
        <g transform="translate(1 0)">
          <path
            fill="#f8f7f5"
            d="M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z"
          />
          <rect x="24" y="10" width="4" height="16" rx="1" fill="#e48fc3" />
        </g>
      </svg>
    </span>
  );
}

/** The 16-unit mark, drawn on whole pixels for tiny sizes. */
export function LogoMarkSmall({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      shapeRendering="crispEdges"
      className="flex-none"
    >
      <path
        fill="currentColor"
        d="M1 3h2v1h-2z M2 3H5L10 13H7Z M2 3h1v10h-1z M1 12h3v1h-3z M9 3h1v10h-1z M8 3h3v1h-3z"
      />
      <rect x="12" y="5" width="2" height="8" fill="var(--accent)" />
    </svg>
  );
}

/** "Noteside" in Newsreader 500, the wordmark half of the lockup. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={"font-serif font-medium tracking-[-0.025em] leading-none " + className}>
      Noteside
    </span>
  );
}
