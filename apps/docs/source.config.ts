import { defineConfig, defineDocs } from "fumadocs-mdx/config";

export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
});

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      // github-dark-default keeps comments at 4.5:1 on the dark code background
      // (paper-3); the stock github-dark comment grey drops below 3:1 there.
      themes: { light: "github-light", dark: "github-dark-default" },
    },
  },
});
