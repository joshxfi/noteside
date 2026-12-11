// The Noteside mark: a serif N drawn on a pixel grid, with the plum block
// cursor beside it. The N takes currentColor and the cursor takes --accent, so
// the mark follows every theme. Two masters: the 16-unit one below 20px (crisp
// edges) and the 32-unit one above it. The 32 master's serif brackets only read
// at 48px and up, so they are drawn only there. Same rules as apps/brand.

export function BrandMark({
  size,
  className,
  cursorClassName,
}: {
  size: number;
  className?: string;
  /** Class for the cursor bar (the empty states blink it). */
  cursorClassName?: string;
}) {
  if (size < 20) {
    return (
      <svg
        className={className}
        width={size}
        height={size}
        viewBox="0 0 16 16"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        <path
          fill="currentColor"
          d="M1 3h2v1h-2z M2 3H5L10 13H7Z M2 3h1v10h-1z M1 12h3v1h-3z M9 3h1v10h-1z M8 3h3v1h-3z"
        />
        <rect className={cursorClassName} x="12" y="5" width="2" height="8" fill="var(--accent)" />
      </svg>
    );
  }
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <g transform="translate(1 0)">
        {/* One path, so the brackets join the stems without antialiasing seams. */}
        <path
          fill="currentColor"
          d={
            size >= 48
              ? `M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z M4 21.5Q4 24 2 24L4 24Z M6 21.5Q6 24 8 24L6 24Z M4 10.5Q4 8 2 8L4 8Z M18 10.5Q18 8 16 8L18 8Z M20 10.5Q20 8 22 8L20 8Z`
              : "M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z"
          }
        />
        <rect
          className={cursorClassName}
          x="24"
          y="10"
          width="4"
          height="16"
          rx="1"
          fill="var(--accent)"
        />
      </g>
    </svg>
  );
}
