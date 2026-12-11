// Noteside logo drawings. The mark is a serif N with the plum cursor beside it,
// drawn on a pixel grid. There are three drawings and <Mark> picks one by size:
//   48 px and up   the 32-unit master with its five bracket curves
//   20 to 47 px    the same master without the brackets
//   under 20 px    the 16-unit drawing, every edge on a whole pixel
// The N fills with currentColor and the cursor with var(--accent), so a parent's
// color and data-theme decide both.

// 32-unit master: serifs, stems and the diagonal.
export const N_32 =
  "M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z";
// The five bracket curves where the serifs meet the stems.
export const BRACKETS_32 =
  "M4 21.5Q4 24 2 24L4 24Z M6 21.5Q6 24 8 24L6 24Z M4 10.5Q4 8 2 8L4 8Z M18 10.5Q18 8 16 8L18 8Z M20 10.5Q20 8 22 8L20 8Z";
// 16-unit drawing for favicons and tiny UI.
export const N_16 =
  "M1 3h2v1h-2z M2 3H5L10 13H7Z M2 3h1v10h-1z M1 12h3v1h-3z M9 3h1v10h-1z M8 3h3v1h-3z";

type MarkProps = {
  size: number;
  className?: string;
  /** Force a drawing instead of choosing by size (used to show the rules). */
  drawing?: "bracketed" | "master" | "pixel";
};

export function Mark({ size, className, drawing }: MarkProps) {
  const pick = drawing ?? (size >= 48 ? "bracketed" : size >= 20 ? "master" : "pixel");
  if (pick === "pixel") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        shapeRendering="crispEdges"
        aria-hidden="true"
        className={className}
      >
        <path fill="currentColor" d={N_16} />
        <rect x="12" y="5" width="2" height="8" fill="var(--accent)" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <g transform="translate(1 0)">
        {/* One path, so the brackets and stems antialias as one shape. */}
        <path fill="currentColor" d={pick === "bracketed" ? `${N_32} ${BRACKETS_32}` : N_32} />
        <rect x="24" y="10" width="4" height="16" rx="1" fill="var(--accent)" />
      </g>
    </svg>
  );
}

/** "Noteside" in Newsreader 500. Alone it trails a cursor; next to the mark it doesn't. */
export function Wordmark({ size, cursor = true }: { size: number; cursor?: boolean }) {
  return (
    <span className="wordmark" style={{ fontSize: size }}>
      Noteside
      {cursor ? <span className="wordmark-cursor" aria-hidden="true" /> : null}
    </span>
  );
}

/**
 * The lockup's mark: the mark on the app icon's tile, so beside the word it reads
 * as an icon rather than a first letter. The tile keeps the icon's fixed colours
 * in both themes (the cursor's --accent is re-scoped to #e48fc3 in .tile); the
 * inner hairline shows it on dark grounds. Mark 0.72 of the tile, corners 0.23.
 */
export function Tile({ size }: { size: number }) {
  return (
    <span className="tile" style={{ width: size, height: size, borderRadius: size * 0.23 }}>
      <Mark size={Math.round(size * 0.72)} />
    </span>
  );
}

/** Tile plus wordmark. The word is 0.8125 of the tile (32 px tile, 26 px word), the gap 0.4. */
export function Lockup({ size }: { size: number }) {
  return (
    <span className="lockup" style={{ gap: Math.round(size * 0.4) }}>
      <Tile size={size} />
      <Wordmark size={Math.round(size * 0.8125)} cursor={false} />
    </span>
  );
}

/**
 * The app icon on its 256 grid: a 220-unit #1d1a1f tile, a 10% white inner
 * hairline, and the bracketed master ×5. The colours are fixed, not themed.
 */
export function AppIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true">
      <rect x="18" y="16" width="220" height="220" rx="50" fill="#1d1a1f" />
      <rect
        x="18.5"
        y="16.5"
        width="219"
        height="219"
        rx="49.5"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.1"
      />
      <g transform="translate(128 126) scale(5) translate(-16 -16)">
        <g transform="translate(1 0)">
          <path fill="#f8f7f5" d={`${N_32} ${BRACKETS_32}`} />
          <rect x="24" y="10" width="4" height="16" rx="1" fill="#e48fc3" />
        </g>
      </g>
    </svg>
  );
}
