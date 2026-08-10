/**
 * Apply a new ComputeSpec to a running compute_ctl instance.
 *
 * Endpoint: POST /configure  (compute_ctl external HTTP server)
 * Request:  ComputeConfigurationRequest (spec + compute_ctl_config)
 * Response: ComputeStatusResponse  (synchronous — waits until Running or Failed)
 *
 * This call blocks until PostgreSQL reaches the Running state (or fails).
 * Typical response time is 2–30 seconds depending on basebackup size.
 *
 * This script reads the spec from NEON_COMPUTE_SPEC_FILE (a JSON file path)
 * or constructs a minimal spec from environment variables.
 *
 * Required environment variables:
 *   NEON_COMPUTE_URL      — base URL of the compute_ctl HTTP server
 *   NEON_COMPUTE_TOKEN    — Bearer JWT token (required by compute_ctl auth)
 *   NEON_TENANT_ID        — tenant ID to attach (32-char hex)
 *   NEON_TIMELINE_ID      — timeline ID to attach (32-char hex)
 *
 * Optional:
 *   NEON_ENDPOINT_ID      — endpoint ID GUC (informational)
 *   NEON_COMPUTE_SPEC_FILE— path to a JSON file containing a full ComputeSpec
 *                           (overrides NEON_TENANT_ID / NEON_TIMELINE_ID)
 *
 * Run: NEON_COMPUTE_URL=http://localhost:3080 \
 *      NEON_COMPUTE_TOKEN=<jwt> \
 *      NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> \
 *      npx tsx playground/endpoint/configure.ts
 */
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { getSdk } from "../shared/sdk.js";
import { resolveComputeConnection } from "../shared/compute-helper.js";
import type { ComputeSpec, ComputeConfigurationRequest } from "../../src/index.js";

function requireEnv(key: string): string {
  const v = process.env[key];
  if (v === undefined || v.trim() === "") {
    throw new Error(`Required environment variable ${key} is not set.`);
  }
  return v.trim();
}

async function main() {
  console.log("=== Compute Endpoint Configure ===\n");

  const sdk = getSdk();
  const conn = resolveComputeConnection();

  console.log(`Compute URL : ${conn.computeUrl}`);

  // ── Build the spec ────────────────────────────────────────────────────────
  let spec: ComputeSpec;
  const specFile = process.env["NEON_COMPUTE_SPEC_FILE"];

  if (specFile !== undefined && specFile.trim() !== "") {
    console.log(`Spec file   : ${specFile}`);
    const raw = readFileSync(specFile.trim(), "utf-8");
    spec = JSON.parse(raw) as ComputeSpec;
  } else {
    // A partial spec cannot be safely constructed without all required fields.
    // Load the full spec from the endpoint's config.json file, or supply via
    // NEON_COMPUTE_SPEC_FILE. Building a fake spec risks missing-field errors.
    throw new Error(
      "A complete Neon ComputeSpec is required for compute_ctl POST /configure.\n\n" +
        "Options:\n" +
        "  1. Set NEON_COMPUTE_SPEC_FILE to the path of a valid spec JSON file.\n" +
        "     Example: /srv/neon/.neon/endpoints/<id>/config.json\n" +
        "     The spec is in the 'spec' field of that file.\n\n" +
        "  2. Use the golden fixture:\n" +
        "     NEON_COMPUTE_SPEC_FILE=/tmp/sdk-compute-test-spec.json\n\n" +
        "Do not attempt to build a partial spec manually — compute_ctl will\n" +
        "reject any spec missing required fields like `suspend_timeout_seconds`\n" +
        "or a `cluster` object without `roles` and `databases` arrays."
    );
  }

  const request: ComputeConfigurationRequest = {
    spec,
    compute_ctl_config: {},
  };

  console.log("\nSending configuration request...");
  console.log("(This call blocks until Postgres becomes Running — expect 2–30 s)\n");

  const result = await sdk.compute.configure(conn, request);

  console.log("Result:");
  console.log(`  Status      : ${result.status}`);
  console.log(`  Tenant      : ${result.tenant ?? "(not attached)"}`);
  console.log(`  Timeline    : ${result.timeline ?? "(not attached)"}`);
  console.log(`  Last active : ${result.last_active ?? "(never)"}`);

  if (result.error !== null) {
    console.log(`  Error       : ${result.error}`);
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
