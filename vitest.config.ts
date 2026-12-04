import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so the test run does not need the React and
// Tailwind plugins; the alias is the same `@/*` mapping tsconfig.app.json uses.
// `__APP_VERSION__` is injected here too, otherwise a page that shows it would
// throw in every test that renders it.
const packageVersion = (
  JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
    version: string;
  }
).version;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(packageVersion),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // The stores read `window.localStorage` and the services ask `isTauri()`,
    // so the tests need a DOM-shaped global, not plain Node.
    environment: "jsdom",
    // Component tests are `.test.tsx`; the plain ones stay `.test.ts`.
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test/setup.ts"],
    restoreMocks: true,
  },
});
