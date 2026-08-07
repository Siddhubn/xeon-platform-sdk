import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Integration tests hit a real cluster — give them enough time.
    testTimeout: 60_000,
    hookTimeout: 30_000,

    // Run test files sequentially so parallel tenant creation doesn't
    // exhaust cluster resources or confuse cleanup.
    pool: "forks",
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },

    // All test files live under tests/
    include: ["tests/**/*.test.ts"],

    // Print each test name as it runs so progress is visible.
    reporter: "verbose",
  },
});
