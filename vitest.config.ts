import { defineConfig } from "vitest/config";

// The root vitest collects the sim and widget unit tests only. e2e/ is its own npm project (Playwright).
export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/widget/test/**/*.test.ts", "apps/widget/src/**/*.test.ts"],
    exclude: ["**/node_modules/**", "e2e/**"],
    testTimeout: 20_000,
  },
});
