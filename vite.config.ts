import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative paths, so the built site works in any folder or sub-path.
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1500 },
});
