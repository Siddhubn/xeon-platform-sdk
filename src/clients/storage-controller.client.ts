import { isAxiosError, type AxiosInstance } from "axios";

import {
  ApiError,
  NotFoundError,
  UnauthorizedError,
} from "../errors/index.js";
import type {
  TenantId,
  TenantInfo,
  TenantCreateRequest,
  TenantCreateResponse,
  TenantDescribeResponse,
} from "../types/tenant.js";
import type {
  TimelineId,
  TimelineInfo,
  TimelineCreateRequest,
  TimelineCreateResponseStorcon,
  TenantTimelineDescribeResponse,
} from "../types/timeline.js";

/**
 * HTTP client for the Neon Storage Controller API.
 *
 * Responsibility: transport only.
 * This class is the boundary between the SDK and the network. It translates
 * method calls into HTTP requests and returns typed response bodies. It knows
 * nothing about business logic, caching, or validation.
 *
 * The AxiosInstance is injected at construction time (via `createHttpClient`)
 * so that connection pooling, timeouts, and retry behaviour are owned by the
 * infrastructure layer and not duplicated here.
 *
 * HTTP errors are converted to SDK error types before propagating:
 *   404 → NotFoundError
 *   401 / 403 → UnauthorizedError
 *   all other HTTP failures → ApiError
 * The original Axios error is preserved as `cause` on every thrown error.
 *
 * Endpoint surface note:
 *   /v1/ prefix         — "Virtual Pageserver": create, delete, get (single
 *                         tenant via passthrough), timeline list (proxied to
 *                         shard-zero pageserver via wildcard route)
 *   /control/v1/ prefix — Administrative surface: list tenants, describe
 *                         tenant, describe a timeline across all shards
 */
export class StorageControllerClient {
  constructor(private readonly client: AxiosInstance) {}

  // ---------------------------------------------------------------------------
  // Private transport helpers
  // ---------------------------------------------------------------------------

  /**
   * Issues a GET request, unwraps `.data`, converts Axios errors to SDK errors.
   * Named `fetch` internally to avoid collision with the public `get()` method.
   */
  private async fetch<T>(path: string): Promise<T> {
    try {
      const response = await this.client.get<T>(path);
      return response.data;
    } catch (err) {
      throw StorageControllerClient.wrapError(err, path);
    }
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    try {
      const response = await this.client.post<T>(path, body);
      return response.data;
    } catch (err) {
      throw StorageControllerClient.wrapError(err, path);
    }
  }

  private async del(path: string): Promise<void> {
    try {
      await this.client.delete(path);
    } catch (err) {
      throw StorageControllerClient.wrapError(err, path);
    }
  }

  private static wrapError(err: unknown, path: string): unknown {
    if (!isAxiosError(err)) {
      return err;
    }
    const status = err.response?.status;
    const serverMessage =
      (err.response?.data as { msg?: string } | undefined)?.msg ??
      err.message;
    const cause = { cause: err };
    if (status === 404) return new NotFoundError("resource", path, cause);
    if (status === 401 || status === 403) return new UnauthorizedError(serverMessage, cause);
    return new ApiError(serverMessage, status, cause);
  }

  // ---------------------------------------------------------------------------
  // Tenant operations
  // ---------------------------------------------------------------------------

  /**
   * Lists all tenants known to the Storage Controller.
   *
   * Calls: GET /control/v1/tenant
   *
   * This endpoint lives on the administrative surface (/control/v1/), not
   * the Virtual Pageserver surface (/v1/), because listing is a cluster-wide
   * administrative operation. The /v1/ prefix does not expose a GET without
   * a tenant ID.
   *
   * Supports optional cursor-based pagination:
   *   limit      — maximum number of tenants to return
   *   startAfter — return only tenants with ID strictly after this value
   */
  async list(options?: {
    limit?: number;
    startAfter?: TenantId;
  }): Promise<TenantDescribeResponse[]> {
    const params = new URLSearchParams();
    if (options?.limit !== undefined) {
      params.set("limit", String(options.limit));
    }
    if (options?.startAfter !== undefined) {
      params.set("start_after", options.startAfter);
    }
    const query = params.size > 0 ? `?${params.toString()}` : "";
    return this.fetch<TenantDescribeResponse[]>(`/control/v1/tenant${query}`);
  }

  /**
   * Returns the live pageserver state for a single tenant.
   *
   * Calls: GET /v1/tenant/:tenant_id
   *
   * Passthrough to the shard-zero pageserver. Returns TenantInfo with live
   * attachment state, physical size, and GC blocking status.
   */
  async get(tenantId: TenantId): Promise<TenantInfo> {
    return this.fetch<TenantInfo>(`/v1/tenant/${tenantId}`);
  }

  /**
   * Returns the full administrative description of a tenant.
   *
   * Calls: GET /control/v1/tenant/:tenant_id
   *
   * Returns shard placements, placement policy, scheduling policies, and
   * tenant config from the Storage Controller's own in-memory state.
   * Does not require the tenant to be attached to a pageserver.
   */
  async describe(tenantId: TenantId): Promise<TenantDescribeResponse> {
    return this.fetch<TenantDescribeResponse>(`/control/v1/tenant/${tenantId}`);
  }

  /**
   * Creates a new tenant on the Storage Controller.
   *
   * Calls: POST /v1/tenant
   *
   * Returns the shard placement assignments chosen by the controller.
   */
  async create(request: TenantCreateRequest): Promise<TenantCreateResponse> {
    return this.post<TenantCreateResponse>("/v1/tenant", request);
  }

  /**
   * Deletes a tenant and all its data. Irreversible.
   *
   * Calls: DELETE /v1/tenant/:tenant_id
   */
  async delete(tenantId: TenantId): Promise<void> {
    return this.del(`/v1/tenant/${tenantId}`);
  }

  // ---------------------------------------------------------------------------
  // Timeline operations
  // ---------------------------------------------------------------------------

  /**
   * Lists all timelines for a tenant.
   *
   * Calls: GET /v1/tenant/:tenant_id/timeline
   *
   * This is a passthrough to the shard-zero pageserver via the Virtual
   * Pageserver wildcard route. The Storage Controller does not have its own
   * timeline list endpoint — it proxies this request directly.
   * Returns Vec<TimelineInfo> from the pageserver.
   */
  async listTimelines(tenantId: TenantId): Promise<TimelineInfo[]> {
    return this.fetch<TimelineInfo[]>(`/v1/tenant/${tenantId}/timeline`);
  }

  /**
   * Returns the Storage Controller's cross-shard description of a timeline.
   *
   * Calls: GET /control/v1/tenant/:tenant_id/timeline/:timeline_id
   *
   * Queries every shard's attached pageserver in parallel and returns
   * TenantTimelineDescribeResponse:
   *   shards              — Vec<TimelineInfo>, one entry per shard
   *   image_consistent_lsn — minimum image LSN across all shards (HADRON only)
   *
   * This is the authoritative multi-shard view. The /v1/ passthrough only
   * returns the shard-zero perspective.
   */
  async getTimeline(
    tenantId: TenantId,
    timelineId: TimelineId
  ): Promise<TenantTimelineDescribeResponse> {
    return this.fetch<TenantTimelineDescribeResponse>(
      `/control/v1/tenant/${tenantId}/timeline/${timelineId}`
    );
  }

  /**
   * Creates a new timeline for a tenant.
   *
   * Calls: POST /v1/tenant/:tenant_id/timeline  (returns 201 Created)
   *
   * The request body is a TimelineCreateRequest with a flattened mode field
   * (serde untagged). The three modes are:
   *   Branch    — branch an existing timeline at an optional ancestor LSN
   *   Bootstrap — create a root timeline (empty database)
   *   ImportPgdata — import Postgres data from S3
   *
   * Returns TimelineCreateResponseStorcon which flattens TimelineInfo and
   * adds an optional safekeepers field.
   */
  async createTimeline(
    tenantId: TenantId,
    request: TimelineCreateRequest
  ): Promise<TimelineCreateResponseStorcon> {
    return this.post<TimelineCreateResponseStorcon>(
      `/v1/tenant/${tenantId}/timeline`,
      request
    );
  }

  /**
   * Deletes a timeline. Irreversible.
   *
   * Calls: DELETE /v1/tenant/:tenant_id/timeline/:timeline_id
   *
   * The Storage Controller waits until the deletion is acknowledged by all
   * shards before returning 200. In-progress deletions may return 202 or 409,
   * which the client handles by retrying internally.
   */
  async deleteTimeline(
    tenantId: TenantId,
    timelineId: TimelineId
  ): Promise<void> {
    return this.del(`/v1/tenant/${tenantId}/timeline/${timelineId}`);
  }
}
