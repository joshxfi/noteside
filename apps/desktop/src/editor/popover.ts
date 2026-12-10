// popover.ts — the small floating panel shared by the math editor
// (math-editor.ts) and the code-language picker (code-lang-picker.ts). Plain
// DOM on <body>, fixed-positioned under an anchor rect that is re-read on
// every scroll and resize, so it follows the editor scroller. A mousedown
// outside it dismisses it. One popover is open at a time.
//
// The editor's refocus paths (editor.tsx) yield to `.av-pop`: opened from the
// palette, the popover takes focus in the same commit the palette's close
// hands focus back to the editor.

export interface PopoverOptions {
  className: string;
  /** Who opened it. `closePopoverFor(owner)` closes it when the owner goes. */
  owner: object;
  /** Where to sit, in viewport coordinates. Null means the anchor is gone,
   *  which dismisses the popover. */
  anchor: () => DOMRect | null;
  /** A mousedown landed outside the popover, or the anchor went away. */
  onDismiss: () => void;
}

export interface Popover {
  el: HTMLDivElement;
  /** Re-place against the anchor (call after the content changes size). */
  place: () => void;
  /** Remove it without calling onDismiss. */
  close: () => void;
}

let current: { pop: Popover; owner: object } | null = null;

export function openPopover(opts: PopoverOptions): Popover {
  current?.pop.close();

  const el = document.createElement("div");
  el.className = `av-pop ${opts.className}`;
  document.body.appendChild(el);

  let closed = false;
  let raf = 0;

  const place = () => {
    if (closed) return;
    const r = opts.anchor();
    if (!r) {
      dismiss();
      return;
    }
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const below = r.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
  };
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      place();
    });
  };
  const onDown = (e: MouseEvent) => {
    if (!el.contains(e.target as globalThis.Node | null)) dismiss();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    if (raf) cancelAnimationFrame(raf);
    document.removeEventListener("mousedown", onDown, true);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onScroll);
    el.remove();
    if (current?.pop === pop) current = null;
  };
  const dismiss = () => {
    if (closed) return;
    close();
    opts.onDismiss();
  };

  document.addEventListener("mousedown", onDown, true);
  // Capture: the editor scroller's scroll events don't bubble to window.
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onScroll);

  const pop: Popover = { el, place, close };
  current = { pop, owner: opts.owner };
  return pop;
}

/** Close the open popover if `owner` opened it (an editor being destroyed). */
export function closePopoverFor(owner: object): void {
  if (current?.owner === owner) current.pop.close();
}
