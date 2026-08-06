import type { AxiosInstance } from "axios";

import type { TenantId, TenantInfo } from "../types/tenant.js";
import type { TimelineId, TimelineInfo } from "../types/timeline.js";

/**
 * HTTP client for the Neon Storage Controller API.
 *
 * Responsibility: transport only.
 * This class is the boundary between the SDK and the network. It translates
 * method calls into HTTP requests and returns typed response bodies. It knows
 * nothing about business logic, caching, or validation — those concerns belong
 * to the service layer above.
 *
 * The AxiosInstance is injected at construction time (via `createHttpClient`)
 * so that connection pooling, timeouts, and retry behaviour are owned by the
 * infrastructure layer and are not duplicated here.
 */
export class StorageControllerClient {
  constructor(private readonly client: AxiosInstance) {}

  // ---------------------------------------------------------------------------
  // Private transport helper
  // ---------------------------------------------------------------------------

  /**
   * Issues a GET request to `path` and returns the parsed response body.
   *
   * Centralises the `response.data` unwrap so public methods stay focused on
   * expressing intent rather than repeating Axios boilerplate. All HTTP errors
   * propagate as-is to the caller.
   */
  private async get<T>(path: string): Promise<T> {
    const response = await this.client.get<T>(path);
    return response.data;
  }

  // ---------------------------------------------------------------------------
  // Tenant operations
  // ---------------------------------------------------------------------------

  /**
   * Returns all tenants known to the Storage Controller.
   *
   * Calls: GET /v1/tenant
   */
  async listTenants(): Promise<TenantInfo[]> {
    return this.get<TenantInfo[]>("/v1/tenant");
  }

  /**
   * Returns detailed information for a single tenant.
   *
   * Calls: GET /v1/tenant/:tenant_id
   *
   * The detail response includes `current_physical_size` and `gc_blocking`,
   * which are absent from the list response.
   */
  async getTenant(tenantId: TenantId): Promise<TenantInfo> {
    return this.get<TenantInfo>(`/v1/tenant/${tenantId}`);
  }

  // ---------------------------------------------------------------------------
  // Timeline operations
  // ---------------------------------------------------------------------------

  /**
   * Returns all timelines for a given tenant.
   *
   * Calls: GET /v1/tenant/:tenant_id/timeline
   */
  async listTimelines(tenantId: TenantId): Promise<TimelineInfo[]> {
    return this.get<TimelineInfo[]>(`/v1/tenant/${tenantId}/timeline`);
  }

  /**
   * Returns detailed information for a single timeline.
   *
   * Calls: GET /v1/tenant/:tenant_id/timeline/:timeline_id
   */
  async getTimeline(
    tenantId: TenantId,
    timelineId: TimelineId
  ): Promise<TimelineInfo> {
    return this.get<TimelineInfo>(
      `/v1/tenant/${tenantId}/timeline/${timelineId}`
    );
  }
}
