// image.ts — markdown images. attrs.src stays EXACTLY as written in the file
// (relative paths included) so serialization is byte-faithful; only the
// DISPLAY URL is resolved, through the resolveSrc option the editor wires up
// (Tauri: convertFileSrc over the notebook root; web/demo: passthrough, where
// a missing file simply shows its alt text).
//
// A LINKED image (`[![build](badge.svg)](https://ci/run)`, the README badge)
// keeps its link target in `href`: images are blocks here and a link mark
// can't wrap one, so the link used to be dropped on save. `href` is data
// only — written back to markdown, never rendered into the DOM.
import { Image, type ImageOptions } from "@tiptap/extension-image";
import { linkDestination } from "./inline-marks";

// The stock options are kept (addOptions spreads the parent), so the type
// extends them. Tiptap 3.35 types the parent renderer against ImageOptions.
export interface NsImageOptions extends ImageOptions {
  resolveSrc: (src: string) => string;
}

const stockRender = Image.config.renderMarkdown!;

export const NsImage = Image.extend<NsImageOptions>({
  addOptions() {
    return {
      ...this.parent!(),
      resolveSrc: (src: string) => src,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      href: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
    };
  },

  renderMarkdown(node, h, ctx) {
    const image = stockRender.call(this, node, h, ctx);
    const href = node.attrs?.href as string | null | undefined;
    // Without href, byte-identical to the stock image.
    return href ? `[${image}](${linkDestination(href)})` : image;
  },

  renderHTML({ node }) {
    const { src, alt, title } = node.attrs as { src: string; alt?: string; title?: string };
    return [
      "img",
      {
        src: this.options.resolveSrc(src),
        alt: alt || undefined,
        title: title || undefined,
        class: "av-image",
        draggable: "false",
      },
    ];
  },
});
