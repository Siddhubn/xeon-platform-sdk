/**
 * MUTATING integration test — compute_ctl POST /configure
 *
 * This test sends a REAL HTTP POST /configure to the live compute_ctl instance.
 * No mocking of any kind.
 *
 * Target: sdk-compute-test endpoint
 *   compute_ctl external HTTP: NEON_COMPUTE_URL (http://127.0.0.1:55633)
 *   endpoint_id:  sdk-compute-test
 *   tenant_id:    c0fd0dc0554e6412323c8af9149fcd7f
 *   timeline_id:  1cee4eb7d97b2ad581482b34faeebc49
 *
 * Fixture used:
 *   tests/fixtures/sdk-compute-test-config.json
 *   — the complete { spec, compute_ctl_config } as returned by config.json
 *     on the server at /srv/neon/.neon/endpoints/sdk-compute-test/config.json
 *
 * Environment variables:
 *   NEON_COMPUTE_URL   — base URL of compute_ctl external HTTP server
 *   NEON_COMPUTE_TOKEN — Bearer JWT (compute_id=sdk-compute-test, aud=compute)
 *
 * If NEON_COMPUTE_URL is not set, the suite is skipped cleanly.
 *
 * Safety:
 *   - The spec sent is the EXACT same spec the compute is already running with.
 *   - The compute will re-configure to the identical state — no data changes.
 *   - The compute must remain Running after the call.
 *   - POST /terminate is NOT called.
 */

import { describe, it, expect, beforeAll } from "vitest";
import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NeonSDK, ApiError } from "../../src/index.js";
import type {
  ComputeStatusResponse,
  ComputeStatus,
  ComputeConfigurationRequest,
} from "../../src/index.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const EXPECTED_TENANT   = "c0fd0dc0554e6412323c8af9149fcd7f";
const EXPECTED_TIMELINE = "1cee4eb7d97b2ad581482b34faeebc49";

const VALID_STATUSES: readonly ComputeStatus[] = [
  "empty", "configuration_pending", "init", "running", "configuration",
  "failed", "termination_pending_fast", "termination_pending_immediate",
  "terminated", "refresh_configuration_pending", "refresh_configuration",
];

// ---------------------------------------------------------------------------
// Skip guard
// ---------------------------------------------------------------------------

const COMPUTE_URL   = process.env["NEON_COMPUTE_URL"];
const COMPUTE_TOKEN = process.env["NEON_COMPUTE_TOKEN"];

const skip =
  COMPUTE_URL === undefined || COMPUTE_URL.trim() === ""
    ? "NEON_COMPUTE_URL is not set — skipping configure integration tests"
    : null;

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

const __dir = fileURLToPath(new URL(".", import.meta.url));
const configFixture = JSON.parse(
  readFileSync(join(__dir, "../fixtures/sdk-compute-test-config.json"), "utf-8")
) as ComputeConfigurationRequest;

// ---------------------------------------------------------------------------
// SDK
// ---------------------------------------------------------------------------

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Test state
// ---------------------------------------------------------------------------

let preStatus:  ComputeStatusResponse;
let configureResponse: ComputeStatusResponse;
let postStatus: ComputeStatusResponse;
let configureError: unknown = null;

// ---------------------------------------------------------------------------
// beforeAll — run all live calls once, capture results
// ---------------------------------------------------------------------------

beforeAll(async () => {
  if (skip !== null) return;

  const conn = { computeUrl: COMPUTE_URL!, authToken: COMPUTE_TOKEN };

  // Step 1: GET /status — verify compute is ready
  preStatus = await sdk.compute.getStatus(conn);

  if (preStatus.status !== "running") {
    throw new Error(
      `Pre-condition failed: compute must be "running" before configure test, ` +
        `got: "${preStatus.status}". Aborting to protect the server.`
    );
  }

  // Step 2: POST /configure with the complete fixture
  try {
    configureResponse = await sdk.compute.configure(conn, configFixture);
  } catch (err) {
    configureError = err;
    // Surface the full server error — do NOT weaken the test
    if (err instanceof ApiError) {
      throw new Error(
        `POST /configure failed with HTTP ${err.statusCode ?? "unknown"}.\n` +
          `SDK message: ${err.message}\n\n` +
          `This indicates an incompatibility between the SDK fixture and the server.\n` +
          `Do NOT silently modify the fixture or types to hide this error.\n` +
          `Investigate the compute_ctl logs and report the exact server-side error.`
      );
    }
    throw err;
  }

  // Step 3: GET /status — verify compute is still running after configure
  postStatus = await sdk.compute.getStatus(conn);
}, 120_000); // configure() blocks until Running — allow up to 2 min

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("compute_ctl POST /configure — integration (MUTATING)", () => {

  // ── Pre-condition checks ────────────────────────────────────────────────

  describe("pre-condition: GET /status before configure", () => {
    it("skips cleanly when NEON_COMPUTE_URL is not set", () => {
      if (skip !== null) { console.log(`  ⚠  ${skip}`); return; }
      expect(COMPUTE_URL).toBeDefined();
    });

    it("compute is running before configure", () => {
      if (skip !== null) return;
      expect(preStatus.status).toBe("running");
    });

    it("pre-status tenant matches expected", () => {
      if (skip !== null) return;
      expect(preStatus.tenant).toBe(EXPECTED_TENANT);
    });

    it("pre-status timeline matches expected", () => {
      if (skip !== null) return;
      expect(preStatus.timeline).toBe(EXPECTED_TIMELINE);
    });
  });

  // ── Fixture validity ────────────────────────────────────────────────────

  describe("fixture: sdk-compute-test-config.json", () => {
    it("fixture has spec and compute_ctl_config at top level", () => {
      if (skip !== null) return;
      expect(configFixture).toHaveProperty("spec");
      expect(configFixture).toHaveProperty("compute_ctl_config");
    });

    it("fixture spec has format_version", () => {
      if (skip !== null) return;
      expect(configFixture.spec.format_version).toBe(1);
    });

    it("fixture spec has suspend_timeout_seconds === -1", () => {
      if (skip !== null) return;
      expect(configFixture.spec.suspend_timeout_seconds).toBe(-1);
    });

    it("fixture spec.cluster.roles is an array", () => {
      if (skip !== null) return;
      expect(Array.isArray(configFixture.spec.cluster.roles)).toBe(true);
    });

    it("fixture spec.cluster.databases is an array", () => {
      if (skip !== null) return;
      expect(Array.isArray(configFixture.spec.cluster.databases)).toBe(true);
    });

    it("fixture compute_ctl_config.jwks has keys array", () => {
      if (skip !== null) return;
      expect(Array.isArray(configFixture.compute_ctl_config.jwks.keys)).toBe(true);
      expect(configFixture.compute_ctl_config.jwks.keys.length).toBeGreaterThan(0);
    });
  });

  // ── POST /configure response ────────────────────────────────────────────

  describe("POST /configure response", () => {
    it("configure() did not throw (real HTTP request accepted)", () => {
      if (skip !== null) return;
      expect(configureError).toBeNull();
      expect(configureResponse).toBeDefined();
    });

    it("response is an object", () => {
      if (skip !== null) return;
      expect(typeof configureResponse).toBe("object");
    });

    it("start_time is a non-empty string", () => {
      if (skip !== null) return;
      expect(typeof configureResponse.start_time).toBe("string");
      expect(configureResponse.start_time.length).toBeGreaterThan(0);
    });

    it("status is a valid ComputeStatus", () => {
      if (skip !== null) return;
      expect(VALID_STATUSES).toContain(configureResponse.status);
    });

    it("tenant is string | null", () => {
      if (skip !== null) return;
      expect(
        configureResponse.tenant === null ||
        typeof configureResponse.tenant === "string"
      ).toBe(true);
    });

    it("timeline is string | null", () => {
      if (skip !== null) return;
      expect(
        configureResponse.timeline === null ||
        typeof configureResponse.timeline === "string"
      ).toBe(true);
    });

    it("last_active is string | null", () => {
      if (skip !== null) return;
      expect(
        configureResponse.last_active === null ||
        typeof configureResponse.last_active === "string"
      ).toBe(true);
    });

    it("error is string | null", () => {
      if (skip !== null) return;
      expect(
        configureResponse.error === null ||
        typeof configureResponse.error === "string"
      ).toBe(true);
    });

    it("configure response status === running", () => {
      if (skip !== null) return;
      expect(configureResponse.status).toBe("running");
    });

    it("configure response tenant === expected tenant", () => {
      if (skip !== null) return;
      expect(configureResponse.tenant).toBe(EXPECTED_TENANT);
    });

    it("configure response timeline === expected timeline", () => {
      if (skip !== null) return;
      expect(configureResponse.timeline).toBe(EXPECTED_TIMELINE);
    });
  });

  // ── Post-configure state ────────────────────────────────────────────────

  describe("post-configure: GET /status after configure", () => {
    it("compute is still running after configure", () => {
      if (skip !== null) return;
      expect(postStatus.status).toBe("running");
    });

    it("post-configure tenant still matches expected", () => {
      if (skip !== null) return;
      expect(postStatus.tenant).toBe(EXPECTED_TENANT);
    });

    it("post-configure timeline still matches expected", () => {
      if (skip !== null) return;
      expect(postStatus.timeline).toBe(EXPECTED_TIMELINE);
    });

    it("compute remained on the same tenant and timeline (no drift)", () => {
      if (skip !== null) return;
      expect(postStatus.tenant).toBe(preStatus.tenant);
      expect(postStatus.timeline).toBe(preStatus.timeline);
    });
  });
});
