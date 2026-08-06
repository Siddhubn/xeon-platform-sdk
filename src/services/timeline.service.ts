import type { StorageControllerClient } from "../clients/storage-controller.client.js";
import type { TenantId } from "../types/tenant.js";
import type {
  TimelineId,
  TimelineInfo,
  TenantTimelineDescribeResponse,
} from "../types/timeline.js";

/**
 * Service layer for timeline operations.
 *
 * Responsibility: orchestration, not transport.
 * Expresses timeline queries in domain terms without any knowledge of HTTP,
 * Axios, URLs, or environment variables.
 *
 * The StorageControllerClient is injected at construction time, keeping this
 * class transport-independent and substitutable in tests.
 *
 * Method overview:
 *   list() → TimelineInfo[]                 pageserver passthrough (shard-zero view)
 *   get()  → TenantTimelineDescribeResponse Storage Controller cross-shard view
 *
 * Endpoint mapping:
 *   list() uses GET /v1/tenant/:id/timeline
 *     Proxied to shard-zero pageserver via Virtual Pageserver wildcard route.
 *     The Storage Controller does not have its own timeline list endpoint.
 *
 *   get() uses GET /control/v1/tenant/:id/timeline/:timeline_id
 *     Queries every shard's attached pageserver in parallel.
 *     Returns TenantTimelineDescribeResponse with one TimelineInfo per shard
 *     plus the minimum image_consistent_lsn across all shards.
 *
 * This difference is intentional and mirrors the Storage Controller
 * architecture: listing is a single-pageserver operation, while getting a
 * full timeline description is a cross-shard aggregation.
 */
export class TimelineService {
  constructor(private readonly storageController: StorageControllerClient) {}

  /**
   * Returns all timelines for a tenant.
   *
   * Calls GET /v1/tenant/:tenantId/timeline — proxied to shard-zero pageserver.
   * Returns Vec<TimelineInfo> from the pageserver directly.
   *
   * @param tenantId - The 32-character hex tenant identifier.
   */
  async list(tenantId: TenantId): Promise<TimelineInfo[]> {
    return this.storageController.listTimelines(tenantId);
  }

  /**
   * Returns the Storage Controller's cross-shard description of a timeline.
   *
   * Calls GET /control/v1/tenant/:tenantId/timeline/:timelineId.
   * Queries every shard's attached pageserver in parallel and returns:
   *   - shards               — one TimelineInfo per shard
   *   - image_consistent_lsn — minimum image LSN across all shards
   *
   * @param tenantId   - The 32-character hex tenant identifier.
   * @param timelineId - The 32-character hex timeline identifier.
   */
  async get(
    tenantId: TenantId,
    timelineId: TimelineId
  ): Promise<TenantTimelineDescribeResponse> {
    return this.storageController.getTimeline(tenantId, timelineId);
  }
}
