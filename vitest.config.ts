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

    // Default suite: unit and schema tests only (no live-server integration tests).
    // Integration tests require a live cluster and must be run explicitly:
    //   npx vitest run tests/integration/01.compute-ctl.status.test.ts
    //   npx vitest run tests/integration/02.compute-ctl.configure.test.ts
    //   npx vitest run tests/integration/03.compute-ctl.terminate.test.ts
    //
    // The 01/02/03 prefix enforces the required execution order:
    //   status (read-only) → configure (idempotent) → terminate (destructive)
    //
    // Running npm test includes only non-integration tests automatically.
    include: ["tests/*.test.ts"],

    // Print each test name as it runs so progress is visible.
    reporter: "verbose",
  },
});
