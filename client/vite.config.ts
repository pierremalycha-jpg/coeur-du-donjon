import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: true,               // accessible depuis le réseau local
    fs: { allow: [".."] },    // autorise l'import de ../shared
  },
  build: { chunkSizeWarningLimit: 2000 },
});
