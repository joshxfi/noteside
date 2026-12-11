import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { ReactNode } from "react";

// A tinted panel instead of Fumadocs' stock callout (a card with a coloured stripe
// down its left edge). Styling lives in app.css (.ns-callout). The content only uses
// `title`; `type` is accepted so a stock `<Callout type="warn">` still renders.
function Callout({
  title,
  type,
  children,
}: {
  title?: ReactNode;
  type?: "info" | "warn" | "warning" | "error" | "success" | "idea";
  children?: ReactNode;
}) {
  const tone = type === "warn" || type === "warning" || type === "error" ? "warn" : "info";
  return (
    <div role="note" className="ns-callout" data-tone={tone}>
      <svg
        className="ns-callout-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      <div className="ns-callout-body">
        {title ? <p className="ns-callout-title">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    Callout,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
