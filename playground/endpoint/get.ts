/**
 * Get the runtime status of a running compute_ctl instance.
 *
 * Endpoint: GET /status  (compute_ctl external HTTP server)
 * Returns:  ComputeStatusResponse
 *
 * This connects to the compute_ctl HTTP server directly — NOT to the Storage
 * Controller. You must know the compute's HTTP address.
 *
 * Required environment variables:
 *   NEON_COMPUTE_URL   — base URL of the compute_ctl HTTP server
 *                        e.g. "http://localhost:3080"
 *
 * Optional:
 *   NEON_COMPUTE_TOKEN — Bearer JWT token for auth
 *
 * In neon_local, find the compute HTTP port with:
 *   neon_local endpoint list
 *   neon_local endpoint start <id>   # port printed on startup
 *
 * Run: NEON_COMPUTE_URL=http://localhost:3080 npx tsx playground/endpoint/get.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { resolveComputeConnection } from "../shared/compute-helper.js";

async function main() {
  console.log("=== Compute Endpoint Get Status ===\n");

  const sdk = getSdk();
  const conn = resolveComputeConnection();

  console.log(`Compute URL : ${conn.computeUrl}`);
  console.log(`Auth token  : ${conn.authToken !== undefined ? "(set)" : "(not set)"}\n`);

  const status = await sdk.compute.getStatus(conn);

  console.log(`Status      : ${status.status}`);
  console.log(`Start time  : ${status.start_time}`);
  console.log(`Tenant      : ${status.tenant ?? "(not attached)"}`);
  console.log(`Timeline    : ${status.timeline ?? "(not attached)"}`);
  console.log(`Last active : ${status.last_active ?? "(never)"}`);

  if (status.error !== null) {
    console.log(`Error       : ${status.error}`);
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
