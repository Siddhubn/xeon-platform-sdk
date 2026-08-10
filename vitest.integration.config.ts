import { defineConfig } from "vitest/config";

/**
 * Vitest configuration for compute_ctl integration tests.
 *
 * These tests require a live compute_ctl instance. They must be run in the
 * order shown — the terminate test leaves the compute terminated.
 *
 * Run all three in order:
 *   npx vitest run --config vitest.integration.config.ts
 *
 * Or individually:
 *   npx vitest run --config vitest.integration.config.ts tests/integration/01.compute-ctl.status.test.ts
 *   npx vitest run --config vitest.integration.config.ts tests/integration/02.compute-ctl.configure.test.ts
 *   npx vitest run --config vitest.integration.config.ts tests/integration/03.compute-ctl.terminate.test.ts
 *
 * Required environment variables (in .env or shell):
 *   NEON_COMPUTE_URL   — base URL of the compute_ctl external HTTP server
 *   NEON_COMPUTE_TOKEN — compute-scoped Bearer JWT
 */
export default defineConfig({
  test: {
    testTimeout:  120_000,
    hookTimeout:  120_000,

    pool: "forks",
    poolOptions: {
      forks: { singleFork: true },
    },

    // Files are run in the sorted order of their names (01→02→03).
    // 03 terminates the compute — always run last.
    include: ["tests/integration/*.test.ts"],
    sequence: { sequencer: undefined },

    reporter: "verbose",
  },
});
