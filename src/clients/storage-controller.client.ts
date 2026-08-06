import { isAxiosError, type AxiosInstance } from "axios";

import {
  ApiError,
  NotFoundError,
  UnauthorizedError,
} from "../errors/index.js";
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
 *
 * HTTP errors are converted to SDK error types before propagating:
 * - 404 → NotFoundError
 * - 401 / 403 → UnauthorizedError
 * - all other HTTP failures → ApiError
 * The original Axios error is preserved as `cause` on every thrown error.
 */
export class StorageControllerClient {
  constructor(private readonly client: AxiosInstance) {}

  // ---------------------------------------------------------------------------
  // Private transport helper
  // ---------------------------------------------------------------------------

  /**
   * Issues a GET request to `path`, unwraps `response.data`, and converts
   * any Axios HTTP error into the appropriate SDK error type.
   */
  private async get<T>(path: string): Promise<T> {
    try {
      const response = await this.client.get<T>(path);
      return response.data;
    } catch (err) {
      throw StorageControllerClient.wrapError(err, path);
    }
  }

  /**
   * Converts an Axios error into the matching SDK error subclass.
   * Non-Axios errors (e.g. programming mistakes) are rethrown unchanged.
   */
  private static wrapError(err: unknown, path: string): unknown {
    if (!isAxiosError(err)) {
      return err;
    }

    const status = err.response?.status;
    const serverMessage =
      (err.response?.data as { msg?: string } | undefined)?.msg ??
      err.message;
    const cause = { cause: err };

    if (status === 404) {
      return new NotFoundError("resource", path, cause);
    }

    if (status === 401 || status === 403) {
      return new UnauthorizedError(serverMessage, cause);
    }

    return new ApiError(serverMessage, status, cause);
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
