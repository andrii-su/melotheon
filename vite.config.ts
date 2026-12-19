import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { renderCompanion } from "./companion/dev-companion.ts";

export default defineConfig({
  // renderCompanion: the app's "Start engine" button starts the local render companion through the dev server
  // (MELOTHEON_COMPANION=auto starts it with the server; =0 turns it off).
  plugins: [react(), renderCompanion()],
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { target: ["es2022", "safari15"] },
  resolve: {
    // @strudel/web's published bundle inlines its own @strudel/core and
    // superdough, while @strudel/soundfonts imports the shared packages. Use
    // web's source entry so both see one sound registry (otherwise soundfonts
    // register where the player never looks).
    alias: [{ find: /^@strudel\/web$/, replacement: "@strudel/web/web.mjs" }],
  },
});
