// Noteside nav lockup: the pixel-grid serif N with its plum cursor, then the
// "Noteside" wordmark in Newsreader and a muted "Docs" label. With the mark beside
// it, the wordmark drops its own cursor. Styling lives in app.css (.ns-logo) so it
// themes with the Fumadocs color variables.
export function Logo() {
  return (
    <span className="ns-logo">
      <svg className="ns-mark" width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <g transform="translate(1 0)">
          <path
            fill="currentColor"
            d="M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z"
          />
          <rect className="ns-mark-cursor" x="24" y="10" width="4" height="16" rx="1" />
        </g>
      </svg>
      <span className="ns-word">Noteside</span>
      <span className="ns-docs">Docs</span>
    </span>
  );
}
