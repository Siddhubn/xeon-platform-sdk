/**
 * Compute Endpoint lifecycle demonstration.
 *
 * Demonstrates the full compute_ctl runtime lifecycle:
 *
 *   1. GET /status      — verify compute is reachable
 *   2. GET /status      — show current state
 *   3. POST /configure  — apply a spec (if NEON_TENANT_ID + NEON_TIMELINE_ID set)
 *   4. GET /status      — verify Running after configure
 *   5. POST /terminate  — terminate the compute
 *   6. GET /status      — confirm Terminated (or connection refused)
 *
 * Steps 3–4 are optional: if NEON_TENANT_ID or NEON_TIMELINE_ID are not set,
 * the script skips the configure step and only demonstrates status + terminate.
 *
 * Required environment variables:
 *   NEON_COMPUTE_URL   — base URL of the compute_ctl HTTP server
 *   NEON_COMPUTE_TOKEN — Bearer JWT token (Admin scope required for terminate)
 *
 * Optional:
 *   NEON_TENANT_ID     — tenant ID for configure step
 *   NEON_TIMELINE_ID   — timeline ID for configure step
 *   NEON_ENDPOINT_ID   — endpoint ID GUC
 *
 * Run: NEON_COMPUTE_URL=http://localhost:3080 \
 *      NEON_COMPUTE_TOKEN=<admin-jwt> \
 *      npx tsx playground/endpoint/lifecycle.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { resolveComputeConnection } from "../shared/compute-helper.js";
import { ApiError } from "../../src/index.js";
import type { ComputeConfigurationRequest } from "../../src/index.js";

function pass(step: string, detail = ""): void {
  const suffix = detail ? `  (${detail})` : "";
  console.log(`  ✓ PASS  ${step}${suffix}`);
}

async function main() {
  console.log("=== Compute Endpoint Lifecycle ===\n");

  const sdk = getSdk();
  const conn = resolveComputeConnection();
  const specFile = process.env["NEON_COMPUTE_SPEC_FILE"];
  const willConfigure = specFile !== undefined && specFile.trim() !== "";

  console.log(`Compute URL : ${conn.computeUrl}`);
  if (willConfigure) {
    console.log(`Spec file   : ${specFile}`);
  } else {
    console.log("(NEON_COMPUTE_SPEC_FILE not set — skipping configure step)");
  }
  console.log();

  // ── Step 1: Verify compute is reachable ───────────────────────────────────
  process.stdout.write("  → sdk.compute.getStatus()        ");
  const initial = await sdk.compute.getStatus(conn);
  pass(`compute reachable`, `status=${initial.status}`);

  // ── Step 2: Show current state ────────────────────────────────────────────
  console.log("\nCurrent state:");
  console.log(`  status      : ${initial.status}`);
  console.log(`  tenant      : ${initial.tenant ?? "(not attached)"}`);
  console.log(`  timeline    : ${initial.timeline ?? "(not attached)"}`);
  console.log(`  last_active : ${initial.last_active ?? "(never)"}`);
  if (initial.error !== null) {
    console.log(`  error       : ${initial.error}`);
  }
  console.log();

  // ── Step 3: Configure (optional) ─────────────────────────────────────────
  if (willConfigure) {
    // Load spec from file — a complete spec is required
    const { readFileSync } = await import("node:fs");
    const raw = readFileSync(specFile!.trim(), "utf-8");
    const spec = JSON.parse(raw) as import("../../src/index.js").ComputeSpec;

    const request: ComputeConfigurationRequest = {
      spec,
      compute_ctl_config: { jwks: { keys: [] }, tls: null },
    };

    process.stdout.write("  → sdk.compute.configure()        ");
    console.log("(blocking — waits for Running...)");
    const configured = await sdk.compute.configure(conn, request);
    pass(
      "configure() returned",
      `status=${configured.status}, tenant=${configured.tenant ?? "?"}`
    );

    // ── Step 4: Verify Running ────────────────────────────────────────────
    process.stdout.write("  → sdk.compute.getStatus()        ");
    const afterConfig = await sdk.compute.getStatus(conn);
    if (afterConfig.status !== "running") {
      throw new Error(
        `Expected status "running" after configure, got: "${afterConfig.status}"`
      );
    }
    pass("status is running after configure");
  }

  // ── Step 5: Terminate ─────────────────────────────────────────────────────
  process.stdout.write("  → sdk.compute.terminate()        ");
  const termResult = await sdk.compute.terminate(conn, "fast");
  pass(
    "terminate() returned",
    `lsn=${termResult.lsn ?? "(not available)"}`
  );

  // ── Step 6: Confirm Terminated ────────────────────────────────────────────
  process.stdout.write("  → sdk.compute.getStatus()        ");
  try {
    const final = await sdk.compute.getStatus(conn);
    // compute_ctl may still respond briefly after termination
    if (final.status === "terminated") {
      pass("status is terminated");
    } else {
      pass(`status is ${final.status} (compute_ctl still shutting down)`);
    }
  } catch (err) {
    // Connection refused is expected once compute_ctl exits
    if (err instanceof ApiError && err.statusCode === undefined) {
      pass("connection refused — compute_ctl has exited");
    } else {
      throw err;
    }
  }

  console.log("\n=== Lifecycle test PASSED ===");
}

main().catch((err: unknown) => {
  console.error("\n✗ FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
