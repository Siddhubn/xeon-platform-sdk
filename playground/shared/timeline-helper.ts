import { NotFoundError } from "../../src/index.js";
import type {
  TenantId,
  TimelineId,
  TimelineInfo,
  TimelineCreateResponseStorcon,
} from "../../src/index.js";
import { randomBytes } from "node:crypto";
import { getSdk } from "./sdk.js";

// ---------------------------------------------------------------------------
// ID generation
// ---------------------------------------------------------------------------

/** Generates a random 32-character hex timeline ID. */
export function generateTimelineId(): string {
  return randomBytes(16).toString("hex");
}

// ---------------------------------------------------------------------------
// Discovery helpers
// ---------------------------------------------------------------------------

/**
 * Returns the first timeline for a given tenant.
 *
 * Uses sdk.timelines.list() — GET /v1/tenant/:id/timeline (pageserver passthrough).
 * Throws an informative error if the tenant has no timelines.
 */
export async function getFirstTimeline(tenantId: TenantId): Promise<TimelineInfo> {
  const sdk = getSdk();
  const timelines = await sdk.timelines.list(tenantId);

  const first = timelines[0];
  if (first === undefined) {
    throw new Error(
      `Tenant ${tenantId} has no timelines. ` +
        "Create one before running this script."
    );
  }

  return first;
}

/**
 * Fetches a timeline by tenant ID + timeline ID (cross-shard describe).
 *
 * Uses sdk.timelines.get() — GET /control/v1/…/timeline/:id.
 * Throws a readable error on 404.
 */
export async function getTimelineOrFail(
  tenantId: TenantId,
  timelineId: TimelineId
) {
  const sdk = getSdk();
  try {
    return await sdk.timelines.get(tenantId, timelineId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      throw new Error(
        `Timeline not found: tenant=${tenantId} timeline=${timelineId}`
      );
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Lifecycle helpers
// ---------------------------------------------------------------------------

/**
 * Creates a new root (Bootstrap) timeline with a random ID.
 *
 * Uses sdk.timelines.create() — POST /v1/tenant/:id/timeline.
 * Always pair with cleanupTemporaryTimeline() in a finally block.
 *
 * @param tenantId  - Tenant to create the timeline under.
 * @param pgVersion - Postgres major version (default: 16).
 */
export async function createTemporaryTimeline(
  tenantId: TenantId,
  pgVersion = 16
): Promise<{ timelineId: TimelineId; response: TimelineCreateResponseStorcon }> {
  const sdk = getSdk();
  const timelineId = generateTimelineId();
  const response = await sdk.timelines.create(tenantId, {
    new_timeline_id: timelineId,
    pg_version: pgVersion,
  });
  return { timelineId, response };
}

/**
 * Deletes a timeline, silently ignoring NotFoundError.
 *
 * Safe to call multiple times (idempotent cleanup). Use in finally blocks
 * after createTemporaryTimeline() so the timeline is always removed even if
 * the test body throws.
 */
export async function cleanupTemporaryTimeline(
  tenantId: TenantId,
  timelineId: TimelineId
): Promise<void> {
  const sdk = getSdk();
  try {
    await sdk.timelines.delete(tenantId, timelineId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return; // already gone — that's fine
    }
    throw err;
  }
}
