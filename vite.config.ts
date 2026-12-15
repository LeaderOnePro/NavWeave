import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    // Local development only. NavWeave v0 is an offline planning POC.
    port: 5173,
    strictPort: false,
    proxy: {
      // Same-origin /api/* for the browser; the Local Host itself binds
      // loopback only and is started separately with `pnpm host`.
      "/api": {
        target: "http://127.0.0.1:43173",
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
