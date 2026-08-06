import { NotFoundError } from "../../src/index.js";
import type { TenantId, TimelineId, TimelineInfo } from "../../src/index.js";
import { getSdk } from "./sdk.js";

// ---------------------------------------------------------------------------
// Discovery helpers
// ---------------------------------------------------------------------------

/**
 * Returns the first timeline for a given tenant.
 *
 * Uses sdk.timelines.list() which calls GET /v1/tenant/:id/timeline
 * (pageserver passthrough). Throws an informative error if the tenant
 * has no timelines.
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
 * Fetches a timeline by tenant ID + timeline ID.
 *
 * Uses sdk.timelines.get() which calls GET /control/v1/…/timeline/:id
 * (cross-shard describe). Throws a readable error on 404.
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
