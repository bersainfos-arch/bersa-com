import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["bersa-ai/model/**/*.{test,spec}.ts", "bersa-ai/image/**/*.{test,spec}.ts", "bersa-ai/scripts/**/*.{test,spec}.ts"],
    testTimeout: 20_000,
  },
});
