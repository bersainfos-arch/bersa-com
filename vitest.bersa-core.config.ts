import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["bersa-ai/src/**/*.{test,spec}.ts"],
    testTimeout: 20_000,
  },
});
