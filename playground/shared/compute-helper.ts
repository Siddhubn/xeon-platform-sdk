/**
 * Shared playground helpers for Compute Endpoint operations.
 *
 * compute_ctl is a per-compute HTTP daemon — each running compute has its own
 * HTTP server. These helpers build EndpointConnection objects from environment
 * variables and provide lifecycle polling.
 *
 * IMPORTANT: Unlike the Storage Controller, there is no cluster-level list
 * endpoint for computes. You must know the compute's HTTP address in advance.
 */
/// <reference types="node" />
import { NeonSDK } from "../../src/index.js";
import type { EndpointConnection } from "../../src/index.js";

// ---------------------------------------------------------------------------
// Connection resolution
// ---------------------------------------------------------------------------

/**
 * Builds an EndpointConnection from environment variables.
 *
 * Required:
 *   NEON_COMPUTE_URL  — base URL of the compute_ctl HTTP server
 *                       e.g. "http://localhost:3080"
 *
 * Optional:
 *   NEON_COMPUTE_TOKEN — Bearer JWT token for auth
 *
 * Throws if NEON_COMPUTE_URL is not set.
 */
export function resolveComputeConnection(): EndpointConnection {
  const computeUrl = process.env["NEON_COMPUTE_URL"];
  if (computeUrl === undefined || computeUrl.trim() === "") {
    throw new Error(
      "NEON_COMPUTE_URL must be set to the base URL of a running compute_ctl instance.\n" +
        "Example:\n" +
        "  NEON_COMPUTE_URL=http://localhost:3080 npx tsx playground/endpoint/get.ts\n\n" +
        "In neon_local, the compute HTTP port is printed when you start an endpoint:\n" +
        "  neon_local endpoint start <endpoint_id>"
    );
  }
  const authToken = process.env["NEON_COMPUTE_TOKEN"];
  return {
    computeUrl: computeUrl.trim(),
    ...(authToken !== undefined && authToken.trim() !== ""
      ? { authToken: authToken.trim() }
      : {}),
  };
}

// ---------------------------------------------------------------------------
// Status polling
// ---------------------------------------------------------------------------

/**
 * Polls sdk.compute.getStatus() until the compute reaches the "running" state.
 *
 * This helper is for playground scripts and integration tests ONLY.
 * The SDK itself does not poll — configure() blocks internally until
 * compute_ctl signals Running, so polling is usually not needed after configure().
 * Use this helper when you need to wait after an external start event.
 *
 * @param sdk       - NeonSDK instance
 * @param conn      - Connection to the target compute
 * @param timeoutMs - Maximum wait time (default: 60 000 ms)
 * @param intervalMs- Poll interval (default: 1 000 ms)
 *
 * @throws Error if the compute reaches "failed" or does not become "running"
 *         within timeoutMs.
 */
export async function waitForRunning(
  sdk: NeonSDK,
  conn: EndpointConnection,
  timeoutMs = 60_000,
  intervalMs = 1_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const status = await sdk.compute.getStatus(conn);

    if (status.status === "running") return;

    if (status.status === "failed") {
      throw new Error(
        `Compute reached "failed" state. Error: ${status.error ?? "(none)"}`
      );
    }

    if (status.status === "terminated") {
      throw new Error("Compute is already terminated — cannot wait for running.");
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `Compute did not reach "running" within ${timeoutMs}ms. ` +
          `Last status: "${status.status}".`
      );
    }

    await new Promise<void>((r) => setTimeout(r, intervalMs));
  }
}
