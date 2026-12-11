// Noteside nav lockup: the pixel-grid serif N with its plum cursor on the app
// icon's tile, then the "Noteside" wordmark in Newsreader and a muted "Docs"
// label. The tile keeps the icon's fixed colours in both themes, so the mark
// reads as an icon rather than a first letter. Styling lives in app.css
// (.ns-logo) so the word and label theme with the Fumadocs color variables.
export function Logo() {
  return (
    <span className="ns-logo">
      <span className="ns-tile" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 32 32">
          <g transform="translate(1 0)">
            <path
              fill="#f8f7f5"
              d="M2 6h4v2h-4z M4 6H10L20 26H14Z M4 6h2v20h-2z M2 24h6v2h-6z M18 6h2v20h-2z M16 6h6v2h-6z"
            />
            <rect x="24" y="10" width="4" height="16" rx="1" fill="#e48fc3" />
          </g>
        </svg>
      </span>
      <span className="ns-word">Noteside</span>
      <span className="ns-docs">Docs</span>
    </span>
  );
}
