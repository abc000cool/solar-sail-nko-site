import { resolve } from "path";
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        paper: resolve(__dirname, "paper.html"),
      },
    },
    chunkSizeWarningLimit: 1200,
  },
});
