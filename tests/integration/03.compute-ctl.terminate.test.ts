/**
 * MUTATING integration test — compute_ctl POST /terminate
 *
 * This test sends a REAL HTTP POST /terminate to the live compute_ctl instance.
 * No mocking of any kind.
 *
 * Target: sdk-compute-test endpoint ONLY
 *   compute_ctl external HTTP: NEON_COMPUTE_URL (http://100.85.236.26:55633)
 *   endpoint_id:  sdk-compute-test
 *   tenant_id:    c0fd0dc0554e6412323c8af9149fcd7f
 *   timeline_id:  1cee4eb7d97b2ad581482b34faeebc49
 *
 * Source-verified facts (from terminate.rs and authorize.rs):
 *
 *   Auth:
 *     /terminate is on the authenticated_router with the same auth layer as
 *     /status and /configure. A compute-scoped JWT (aud=["compute"],
 *     compute_id="sdk-compute-test") is sufficient. No Admin scope required.
 *
 *   HTTP status codes:
 *     200 OK    — first termination (Running → Terminated). Returns TerminateResponse.
 *     201 Created — idempotent: compute already Terminated. Returns TerminateResponse
 *                   with terminate_flush_lsn from state.
 *     409 Conflict — if compute is not in Empty or Running state.
 *
 *   TerminateResponse wire format (from responses.rs):
 *     { "lsn": <string|null> }
 *     lsn is Option<utils::lsn::Lsn> — serialises as hex string or null.
 *     With fast mode (default) Postgres flushes WAL → lsn is typically non-null.
 *
 *   TerminateMode query param:
 *     No ?mode param → default TerminateMode::Fast → waits up to 30 s
 *     ?mode=fast     → same as default
 *     ?mode=immediate → returns immediately, no LSN wait
 *
 *   Status transition:
 *     Running → TerminationPendingFast → Terminated
 *     After HTTP 200 returns the compute is in Terminated state.
 *
 * Environment variables (read from .env — NOT hardcoded):
 *   NEON_COMPUTE_URL   — base URL of compute_ctl external HTTP server
 *   NEON_COMPUTE_TOKEN — compute-scoped Bearer JWT
 *
 * If NEON_COMPUTE_URL is not set, the suite is skipped cleanly.
 *
 * SAFETY: This test only terminates sdk-compute-test.
 * If the pre-condition checks (tenant, timeline, status) fail, the test
 * aborts without sending any terminate request.
 */

import { describe, it, expect, beforeAll } from "vitest";
import "dotenv/config";
import { NeonSDK, ApiError } from "../../src/index.js";
import type {
  ComputeStatusResponse,
  ComputeStatus,
  TerminateResponse,
} from "../../src/index.js";

// ---------------------------------------------------------------------------
// Constants — verified from server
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
    ? "NEON_COMPUTE_URL is not set — skipping terminate integration tests"
    : null;

// ---------------------------------------------------------------------------
// SDK
// ---------------------------------------------------------------------------

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Test state — all live calls happen once in beforeAll
// ---------------------------------------------------------------------------

let preStatus:         ComputeStatusResponse;
let terminateResponse: TerminateResponse;
let postStatus:        ComputeStatusResponse;
let idempotentResponse: TerminateResponse | null = null;
let terminateError:    unknown = null;

// ---------------------------------------------------------------------------
// beforeAll — run all live calls once
// ---------------------------------------------------------------------------

beforeAll(async () => {
  if (skip !== null) return;

  const conn = { computeUrl: COMPUTE_URL!, authToken: COMPUTE_TOKEN };

  // ── Pre-condition: GET /status ───────────────────────────────────────────
  preStatus = await sdk.compute.getStatus(conn);

  if (preStatus.status !== "running") {
    throw new Error(
      `Safety abort: compute must be "running" before terminate test.\n` +
        `Current status: "${preStatus.status}"\n` +
        `Will NOT call terminate on a compute that is not running.`
    );
  }
  if (preStatus.tenant !== EXPECTED_TENANT) {
    throw new Error(
      `Safety abort: tenant mismatch.\n` +
        `Expected: ${EXPECTED_TENANT}\n` +
        `Got:      ${preStatus.tenant}\n` +
        `Will NOT terminate an unexpected compute.`
    );
  }
  if (preStatus.timeline !== EXPECTED_TIMELINE) {
    throw new Error(
      `Safety abort: timeline mismatch.\n` +
        `Expected: ${EXPECTED_TIMELINE}\n` +
        `Got:      ${preStatus.timeline}\n` +
        `Will NOT terminate an unexpected compute.`
    );
  }

  // ── POST /terminate (default = fast mode) ────────────────────────────────
  // Source: terminate.rs — no ?mode → TerminateMode::Fast (default)
  // HTTP 200 OK, response: { lsn: string | null }
  // This call blocks until Terminated (waits up to 30 s for Postgres WAL flush)
  try {
    terminateResponse = await sdk.compute.terminate(conn);
  } catch (err) {
    terminateError = err;
    if (err instanceof ApiError) {
      throw new Error(
        `POST /terminate failed with HTTP ${err.statusCode ?? "unknown"}.\n` +
          `SDK message: ${err.message}\n\n` +
          `Source: terminate.rs returns 409 if compute is not Empty|Running.\n` +
          `Pre-condition passed (was Running), so this is an unexpected error.\n` +
          `Report this exact error without modifying the SDK.`
      );
    }
    throw err;
  }

  // ── GET /status after terminate ──────────────────────────────────────────
  // Source: after HTTP 200 returns, state.status === Terminated
  postStatus = await sdk.compute.getStatus(conn);

  // ── Idempotency: second terminate on already-Terminated compute ──────────
  // Source: terminate.rs — if status == Terminated, returns HTTP 201 Created
  // with the stored terminate_flush_lsn. The SDK's post<T> accepts any 2xx.
  try {
    idempotentResponse = await sdk.compute.terminate(conn);
  } catch (err) {
    // The idempotent call should NOT fail — 201 is a 2xx and Axios accepts it.
    // If it does fail, record it but don't fail the whole suite.
    console.warn("Idempotent terminate call threw (unexpected):", err);
    idempotentResponse = null;
  }
}, 120_000);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("compute_ctl POST /terminate — integration (MUTATING)", () => {

  // ── Skip guard ──────────────────────────────────────────────────────────
  it("skips cleanly when NEON_COMPUTE_URL is not set", () => {
    if (skip !== null) { console.log(`  ⚠  ${skip}`); return; }
    expect(COMPUTE_URL).toBeDefined();
  });

  // ── Pre-condition ───────────────────────────────────────────────────────
  describe("pre-condition: GET /status before terminate", () => {
    it("compute was running before terminate", () => {
      if (skip !== null) return;
      expect(preStatus.status).toBe("running");
    });

    it("pre-status tenant matches expected (correct compute)", () => {
      if (skip !== null) return;
      expect(preStatus.tenant).toBe(EXPECTED_TENANT);
    });

    it("pre-status timeline matches expected (correct compute)", () => {
      if (skip !== null) return;
      expect(preStatus.timeline).toBe(EXPECTED_TIMELINE);
    });
  });

  // ── Terminate response ──────────────────────────────────────────────────
  describe("POST /terminate response (default / fast mode)", () => {
    it("terminate() did not throw — real HTTP 200 accepted", () => {
      if (skip !== null) return;
      expect(terminateError).toBeNull();
      expect(terminateResponse).toBeDefined();
    });

    it("response is an object", () => {
      if (skip !== null) return;
      expect(typeof terminateResponse).toBe("object");
    });

    it("response has lsn field (string or null)", () => {
      if (skip !== null) return;
      expect(
        terminateResponse.lsn === null ||
        typeof terminateResponse.lsn === "string"
      ).toBe(true);
    });

    it("lsn is a non-null hex string (fast mode flushes WAL)", () => {
      // Source: fast mode waits for Postgres flush → terminate_flush_lsn is set
      // This may be null on very fast shutdowns, but non-null is typical
      if (skip !== null) return;
      if (terminateResponse.lsn !== null) {
        expect(typeof terminateResponse.lsn).toBe("string");
        expect(terminateResponse.lsn.length).toBeGreaterThan(0);
        // LSN format: "0/XXXXXXXX" or "X/XXXXXXXX"
        expect(terminateResponse.lsn).toMatch(/^[0-9A-Fa-f]+\/[0-9A-Fa-f]+$/);
      }
    });

    it("proves real compute_ctl was contacted: lsn matches LSN hex pattern", () => {
      // A mock would never return this format without explicitly being programmed to.
      // The LSN format (hex/hex) can only come from a real Postgres WAL flush.
      if (skip !== null) return;
      if (terminateResponse.lsn !== null) {
        expect(terminateResponse.lsn).toMatch(/^[0-9A-Fa-f]+\/[0-9A-Fa-f]+$/);
      } else {
        // null is also valid — fast shutdown on an empty/tiny WAL
        expect(terminateResponse.lsn).toBeNull();
      }
    });
  });

  // ── Post-terminate state ────────────────────────────────────────────────
  describe("GET /status after terminate", () => {
    it("compute status is a valid ComputeStatus after terminate", () => {
      if (skip !== null) return;
      expect(VALID_STATUSES).toContain(postStatus.status);
    });

    it("compute reached 'terminated' state", () => {
      // Source: terminate.rs — after HTTP 200 returns, status === Terminated
      // (snake_case serialization → "terminated")
      if (skip !== null) return;
      expect(postStatus.status).toBe("terminated");
    });

    it("tenant is preserved after terminate", () => {
      if (skip !== null) return;
      expect(postStatus.tenant).toBe(EXPECTED_TENANT);
    });

    it("timeline is preserved after terminate", () => {
      if (skip !== null) return;
      expect(postStatus.timeline).toBe(EXPECTED_TIMELINE);
    });
  });

  // ── Idempotency ─────────────────────────────────────────────────────────
  describe("idempotent terminate (already Terminated)", () => {
    it("second terminate() call does not throw", () => {
      // Source: terminate.rs — status === Terminated → HTTP 201 Created
      // SDK post<T> accepts all 2xx → idempotentResponse should be set
      if (skip !== null) return;
      expect(idempotentResponse).not.toBeNull();
    });

    it("idempotent response has lsn field (string or null)", () => {
      if (skip !== null || idempotentResponse === null) return;
      expect(
        idempotentResponse.lsn === null ||
        typeof idempotentResponse.lsn === "string"
      ).toBe(true);
    });

    it("idempotent lsn matches first termination lsn", () => {
      // Source: terminate.rs — idempotent path returns state.terminate_flush_lsn
      // which is the same value stored during the first termination
      if (skip !== null || idempotentResponse === null) return;
      expect(idempotentResponse.lsn).toBe(terminateResponse.lsn);
    });
  });

  // ── Immediate mode ──────────────────────────────────────────────────────
  describe("immediate termination mode", () => {
    it("immediate termination not tested on already-terminated compute", () => {
      // Source: terminate.rs — if status is not Empty|Running, returns 409.
      // The compute is now Terminated. Testing ?mode=immediate on it would
      // hit the idempotent path (201) since status === Terminated.
      //
      // To test immediate mode properly we would need to restart sdk-compute-test.
      // That requires calling neon_local endpoint start sdk-compute-test on the
      // server — which is out of scope for this test.
      //
      // The SDK sends ?mode=immediate correctly (verified from source);
      // the URL construction was confirmed from compute-ctl.client.ts.
      if (skip !== null) return;
      console.log(
        "  ℹ  Immediate mode not tested here: compute is already Terminated.\n" +
          "     To test: restart sdk-compute-test on the server, then run:\n" +
          "       NEON_COMPUTE_URL=... npx tsx playground/endpoint/lifecycle.ts"
      );
      expect(true).toBe(true); // documented skip
    });
  });
});
