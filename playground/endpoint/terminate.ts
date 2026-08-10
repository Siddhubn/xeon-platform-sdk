/**
 * Terminate a running compute_ctl instance.
 *
 * Endpoint: POST /terminate[?mode=fast|immediate]
 *           (compute_ctl external HTTP server)
 * Request:  query parameter only — no body
 * Response: TerminateResponse  { lsn: string | null }
 *
 * Auth: requires Admin-scoped JWT token.
 *
 * Modes:
 *   fast (default) — waits up to 30 s; flushes WAL and returns the LSN
 *   immediate      — returns immediately after termination; LSN is null
 *
 * Required environment variables:
 *   NEON_COMPUTE_URL   — base URL of the compute_ctl HTTP server
 *   NEON_COMPUTE_TOKEN — Admin-scoped Bearer JWT token (required for terminate)
 *
 * Optional:
 *   NEON_TERMINATE_MODE — "fast" (default) | "immediate"
 *
 * Run: NEON_COMPUTE_URL=http://localhost:3080 \
 *      NEON_COMPUTE_TOKEN=<admin-jwt> \
 *      npx tsx playground/endpoint/terminate.ts
 *
 * Run: NEON_COMPUTE_URL=http://localhost:3080 \
 *      NEON_COMPUTE_TOKEN=<admin-jwt> \
 *      NEON_TERMINATE_MODE=immediate \
 *      npx tsx playground/endpoint/terminate.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { resolveComputeConnection } from "../shared/compute-helper.js";
import type { TerminateMode } from "../../src/index.js";

const VALID_MODES: readonly TerminateMode[] = ["fast", "immediate"];

async function main() {
  console.log("=== Compute Endpoint Terminate ===\n");

  const sdk = getSdk();
  const conn = resolveComputeConnection();

  // Validate and parse mode
  const envMode = process.env["NEON_TERMINATE_MODE"];
  let mode: TerminateMode | undefined;
  if (envMode !== undefined && envMode.trim() !== "") {
    const v = envMode.trim() as TerminateMode;
    if (!(VALID_MODES as readonly string[]).includes(v)) {
      throw new Error(
        `NEON_TERMINATE_MODE must be one of: ${VALID_MODES.join(", ")}. Got: "${envMode}"`
      );
    }
    mode = v;
  }

  console.log(`Compute URL    : ${conn.computeUrl}`);
  console.log(`Terminate mode : ${mode ?? "fast (default)"}`);
  console.log();

  // Show state before termination
  const before = await sdk.compute.getStatus(conn);
  console.log(`Current status : ${before.status}`);
  console.log();

  // Terminate
  console.log("Sending terminate request...");
  if (mode === "immediate") {
    console.log("(immediate mode — will return as soon as all components stop)");
  } else {
    console.log("(fast mode — will wait up to 30 s for WAL flush)");
  }
  console.log();

  const result = await sdk.compute.terminate(conn, mode);

  console.log("Terminated.");
  console.log(`  Flush LSN : ${result.lsn ?? "(not available)"}`);

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
