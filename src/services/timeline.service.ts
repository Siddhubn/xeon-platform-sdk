import type { StorageControllerClient } from "../clients/storage-controller.client.js";
import type { TenantId } from "../types/tenant.js";
import type { TimelineId, TimelineInfo } from "../types/timeline.js";

/**
 * Service layer for timeline operations.
 *
 * Responsibility: orchestration, not transport.
 * Expresses timeline queries in domain terms without any knowledge of HTTP,
 * Axios, URLs, or environment variables.
 *
 * The StorageControllerClient is injected at construction time, keeping this
 * class transport-independent and substitutable in tests.
 */
export class TimelineService {
  constructor(private readonly storageController: StorageControllerClient) {}

  /**
   * Returns all timelines that belong to the given tenant.
   *
   * @param tenantId - The 32-character hex tenant identifier.
   */
  async list(tenantId: TenantId): Promise<TimelineInfo[]> {
    return this.storageController.listTimelines(tenantId);
  }

  /**
   * Returns detailed information for a single timeline.
   *
   * @param tenantId   - The 32-character hex tenant identifier.
   * @param timelineId - The 32-character hex timeline identifier.
   */
  async get(tenantId: TenantId, timelineId: TimelineId): Promise<TimelineInfo> {
    return this.storageController.getTimeline(tenantId, timelineId);
  }
}
