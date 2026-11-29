import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so the test run does not need the React and
// Tailwind plugins; the alias is the same `@/*` mapping tsconfig.app.json uses.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // The stores read `window.localStorage` and the services ask `isTauri()`,
    // so the tests need a DOM-shaped global, not plain Node.
    environment: "jsdom",
    include: ["src/**/*.test.ts"],
    restoreMocks: true,
  },
});
