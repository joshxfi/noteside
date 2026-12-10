// hover-handle.ts — ONE shared drag grip for the hovered top-level block.
// mousemove repositions a single absolutely-positioned element (no per-block
// React state or DOM — the AGENTS.md pointer-affordance rule); mousedown
// node-selects the block so ProseMirror's native drag machinery moves it, and
// a plain click leaves that block selected and opens the block menu
// (block-menu.ts: turn into, move, duplicate, delete).
import { Extension } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { type BlockMenuOptions, openBlockMenu } from "./block-menu";
import { closePopoverFor } from "./popover";

const GRIP_TEXT = "⋮⋮";

export type HoverHandleOptions = BlockMenuOptions;

function topLevelPosAt(view: EditorView, coords: { left: number; top: number }): number | null {
  const hit = view.posAtCoords(coords);
  if (!hit) return null;
  // inside a block: depth ≥ 1 → the child index at depth 0 gives its start
  const $pos = view.state.doc.resolve(hit.pos);
  if ($pos.depth === 0) {
    // between blocks — use the node right after when there is one
    const idx = $pos.index(0);
    if (idx >= view.state.doc.childCount) return null;
    let pos = 0;
    for (let k = 0; k < idx; k++) pos += view.state.doc.child(k).nodeSize;
    return pos;
  }
  return $pos.before(1);
}

export const HoverHandle = Extension.create<HoverHandleOptions>({
  name: "nsHoverHandle",

  addOptions() {
    return { dispatch: () => {}, getOverrides: () => undefined, notify: () => {} };
  },

  onDestroy() {
    closePopoverFor(this.editor);
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const options = this.options;
    return [
      new Plugin({
        key: new PluginKey("nsHoverHandle"),
        view(view) {
          const grip = document.createElement("div");
          grip.className = "av-grip";
          grip.textContent = GRIP_TEXT;
          grip.title = "Drag to move. Click for block actions.";
          grip.setAttribute("draggable", "true");
          let gripPos: number | null = null;

          // view.dom is not on the page yet when the plugin view constructs
          // (EditorContent attaches it afterwards) — resolve the host lazily
          // on the first pointer move, which can only happen post-mount.
          const ensureHost = (): HTMLElement | null => {
            if (grip.isConnected) return grip.parentElement;
            const host = view.dom.closest(".av-cm") as HTMLElement | null;
            host?.appendChild(grip);
            return host;
          };

          const hide = () => {
            grip.classList.remove("is-visible");
            gripPos = null;
          };

          // The scroller moves the blocks under a stationary pointer (a wheel
          // scroll fires no mousemove), which left the grip floating beside
          // nothing — hide it, the next pointer move re-places it. Resolved
          // lazily with the host, for the same mount-order reason.
          let scroller: Element | null = null;
          const hookScroller = (host: HTMLElement) => {
            if (scroller) return;
            scroller = host.querySelector(".av-editor-scroll");
            scroller?.addEventListener("scroll", hide, { passive: true });
          };

          const onMove = (e: MouseEvent) => {
            // never while dragging, and not for hovers over the grip itself
            if (e.buttons !== 0 || grip.contains(e.target as Node)) return;
            const host = ensureHost();
            const pos = topLevelPosAt(view, { left: e.clientX + 40, top: e.clientY });
            if (pos === null) {
              hide();
              return;
            }
            // Same block as last time and still shown: nothing to re-measure.
            // Without this every mousemove read two rects and wrote two styles —
            // a layout flush per pointer event while merely crossing a block.
            if (pos === gripPos && grip.classList.contains("is-visible")) return;
            const node = view.state.doc.nodeAt(pos);
            if (!node) {
              hide();
              return;
            }
            const dom = view.nodeDOM(pos) as HTMLElement | null;
            if (!dom || !host) return;
            hookScroller(host);
            // Viewport-rect deltas: .av-cm doesn't scroll itself (the inner
            // EditorContent wrapper does), so no scrollTop bookkeeping.
            const rect = dom.getBoundingClientRect();
            const hostRect = host.getBoundingClientRect();
            grip.style.top = `${rect.top - hostRect.top}px`;
            grip.style.left = `${Math.max(2, rect.left - hostRect.left - 26)}px`;
            grip.classList.add("is-visible");
            gripPos = pos;
          };

          // Node-select on grab so PM's own drag handling moves the block.
          const onGripDown = () => {
            if (gripPos === null) return;
            const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, gripPos));
            view.dispatch(tr);
          };
          const onGripDragStart = (e: DragEvent) => {
            if (gripPos === null) return;
            // Delegate to PM: synthesize the drag from the selected node
            const sel = view.state.selection;
            if (!(sel instanceof NodeSelection)) return;
            const slice = sel.content();
            view.dragging = { slice, move: true };
            const dom = view.nodeDOM(gripPos) as HTMLElement | null;
            if (dom && e.dataTransfer) {
              e.dataTransfer.setDragImage(dom, 0, 0);
              e.dataTransfer.setData("text/plain", dom.textContent ?? "");
              e.dataTransfer.effectAllowed = "move";
            }
          };

          // The grip is not focusable, so its mousedown blurs the editor.
          // `click` fires only when no drag happened: it opens the block menu,
          // which takes focus and hands it back to the editor on Esc or a
          // row, the block still selected. After a drag, `dragend` refocuses
          // (PM refocuses on a drop, not on a cancelled drag). No
          // preventDefault on mousedown: it may keep WebKit from starting
          // the drag.
          // The grip sits beside the text but outside view.dom, so reaching
          // for it fires view.dom's mouseleave. Hiding then (pointer-events
          // off) dropped the click onto the editor under it. Hide only when
          // the pointer leaves for somewhere that is neither of the two.
          const onLeave = (e: MouseEvent) => {
            const to = e.relatedTarget as Node | null;
            if (to && (grip.contains(to) || view.dom.contains(to))) return;
            hide();
          };
          const refocus = () => {
            if (!view.hasFocus()) view.focus();
          };
          const onGripClick = () => {
            const sel = view.state.selection;
            if (!(sel instanceof NodeSelection) || sel.from !== gripPos) {
              refocus();
              return;
            }
            openBlockMenu(editor, sel.from, options);
          };

          // Listen on view.dom (always available); the grip itself hangs off
          // .av-cm so its absolute positioning has the right containing block.
          view.dom.addEventListener("mousemove", onMove);
          view.dom.addEventListener("mouseleave", onLeave);
          grip.addEventListener("mouseleave", onLeave);
          grip.addEventListener("mousedown", onGripDown);
          grip.addEventListener("dragstart", onGripDragStart);
          grip.addEventListener("click", onGripClick);
          grip.addEventListener("dragend", refocus);

          return {
            destroy() {
              view.dom.removeEventListener("mousemove", onMove);
              view.dom.removeEventListener("mouseleave", onLeave);
              grip.removeEventListener("click", onGripClick);
              scroller?.removeEventListener("scroll", hide);
              grip.remove();
            },
          };
        },
      }),
    ];
  },
});
