/**
 * Integration test — compute_ctl GET /status
 *
 * Tests the REAL compute_ctl HTTP API via the public SDK.
 * No mocking of any kind: no Axios mock, no ComputeCtlClient mock,
 * no EndpointService mock, no HTTP response mock.
 *
 * Target: sdk-compute-test endpoint
 *   compute_ctl external HTTP: NEON_COMPUTE_URL (e.g. http://127.0.0.1:55633)
 *   endpoint_id: sdk-compute-test
 *   tenant_id:   c0fd0dc0554e6412323c8af9149fcd7f
 *   timeline_id: 1cee4eb7d97b2ad581482b34faeebc49
 *
 * Environment variables:
 *   NEON_COMPUTE_URL   — base URL of the compute_ctl external HTTP server
 *   NEON_COMPUTE_TOKEN — Bearer JWT with compute_id=sdk-compute-test and aud=compute
 *
 * If NEON_COMPUTE_URL is not set, the entire suite is skipped cleanly.
 */

import { describe, it, expect, beforeAll } from "vitest";
import "dotenv/config";
import { NeonSDK } from "../../src/index.js";
import type { ComputeStatusResponse, ComputeStatus } from "../../src/index.js";

// ---------------------------------------------------------------------------
// Valid ComputeStatus values — verified from responses.rs
// #[serde(rename_all = "snake_case")]
// ---------------------------------------------------------------------------
const VALID_STATUSES: readonly ComputeStatus[] = [
  "empty",
  "configuration_pending",
  "init",
  "running",
  "configuration",
  "failed",
  "termination_pending_fast",
  "termination_pending_immediate",
  "terminated",
  "refresh_configuration_pending",
  "refresh_configuration",
];

// ---------------------------------------------------------------------------
// Skip guard
// ---------------------------------------------------------------------------

const COMPUTE_URL = process.env["NEON_COMPUTE_URL"];
const COMPUTE_TOKEN = process.env["NEON_COMPUTE_TOKEN"];

const skipReason =
  COMPUTE_URL === undefined || COMPUTE_URL.trim() === ""
    ? "NEON_COMPUTE_URL is not set — skipping compute_ctl integration tests"
    : null;

// ---------------------------------------------------------------------------
// SDK setup
// ---------------------------------------------------------------------------

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("compute_ctl GET /status — integration", () => {
  let response: ComputeStatusResponse;

  beforeAll(async () => {
    if (skipReason !== null) return;

    response = await sdk.compute.getStatus({
      computeUrl: COMPUTE_URL!,
      authToken: COMPUTE_TOKEN,
    });
  }, 15_000);

  it("skips gracefully when NEON_COMPUTE_URL is not set", () => {
    if (skipReason !== null) {
      console.log(`  ⚠  ${skipReason}`);
      return;
    }
    // Not skipped — remaining tests will run
    expect(COMPUTE_URL).toBeDefined();
  });

  it("GET /status returns an object (real HTTP response received)", () => {
    if (skipReason !== null) return;
    expect(response).toBeDefined();
    expect(typeof response).toBe("object");
  });

  it("start_time is a non-empty string", () => {
    if (skipReason !== null) return;
    expect(typeof response.start_time).toBe("string");
    expect(response.start_time.length).toBeGreaterThan(0);
  });

  it("status is one of the valid ComputeStatus values", () => {
    if (skipReason !== null) return;
    expect(VALID_STATUSES).toContain(response.status);
  });

  it("tenant is string | null", () => {
    if (skipReason !== null) return;
    expect(
      response.tenant === null || typeof response.tenant === "string"
    ).toBe(true);
  });

  it("timeline is string | null", () => {
    if (skipReason !== null) return;
    expect(
      response.timeline === null || typeof response.timeline === "string"
    ).toBe(true);
  });

  it("last_active is string | null", () => {
    if (skipReason !== null) return;
    expect(
      response.last_active === null || typeof response.last_active === "string"
    ).toBe(true);
  });

  it("error is string | null", () => {
    if (skipReason !== null) return;
    expect(
      response.error === null || typeof response.error === "string"
    ).toBe(true);
  });

  // ── Assertions specific to sdk-compute-test ──────────────────────────────

  it("tenant === c0fd0dc0554e6412323c8af9149fcd7f (sdk-compute-test tenant)", () => {
    if (skipReason !== null) return;
    expect(response.tenant).toBe("c0fd0dc0554e6412323c8af9149fcd7f");
  });

  it("timeline === 1cee4eb7d97b2ad581482b34faeebc49 (sdk-compute-test timeline)", () => {
    if (skipReason !== null) return;
    expect(response.timeline).toBe("1cee4eb7d97b2ad581482b34faeebc49");
  });

  it("status === running (sdk-compute-test is running)", () => {
    if (skipReason !== null) return;
    expect(response.status).toBe("running");
  });
});
