import type { StorageControllerClient } from "../clients/storage-controller.client.js";
import type { TenantId, TenantInfo } from "../types/tenant.js";

/**
 * Service layer for tenant operations.
 *
 * Responsibility: orchestration, not transport.
 * This layer sits above the HTTP client and below NeonSDK. Its job is to
 * express tenant operations in domain terms (`list`, `get`) without any
 * knowledge of HTTP, Axios, URLs, or environment variables.
 *
 * The StorageControllerClient is injected at construction time, which keeps
 * this class transport-independent and straightforward to test by substituting
 * a fake client.
 */
export class TenantService {
  constructor(private readonly storageController: StorageControllerClient) {}

  /**
   * Returns all tenants known to the Storage Controller.
   */
  async list(): Promise<TenantInfo[]> {
    return this.storageController.listTenants();
  }

  /**
   * Returns detailed information for a single tenant.
   *
   * @param id - The 32-character hex tenant identifier.
   */
  async get(id: TenantId): Promise<TenantInfo> {
    return this.storageController.getTenant(id);
  }
}
