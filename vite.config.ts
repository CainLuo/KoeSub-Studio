import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The About panel must show the version that was actually built, not a literal
// that drifts from package.json as soon as a release bumps it.
const packageVersion = (
  JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
    version: string;
  }
).version;

// Tauri expects a fixed port and ignores Vite's HMR host guessing.
const host = process.env.TAURI_DEV_HOST;

// Mirrors the `@/*` path mapping in tsconfig.app.json so the bundler and the
// type checker cannot disagree about module resolution.
const srcAlias = fileURLToPath(new URL("./src", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(packageVersion),
  },
  resolve: {
    alias: {
      "@": srcAlias,
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    target: ["es2022", "chrome120", "safari16"],
    sourcemap: true,
  },
});
