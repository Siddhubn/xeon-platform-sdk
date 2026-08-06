import { config } from "./config.js";
import { StorageControllerClient } from "./clients/storage-controller.client.js";
import { TenantService } from "./services/tenant.service.js";
import { TimelineService } from "./services/timeline.service.js";
import { createHttpClient } from "./utils/http.js";

// ---------------------------------------------------------------------------
// Internal client builders
// One function per future client keeps the NeonSDK constructor a flat list of
// property assignments. When PageserverClient, MinioClient, or
// EndpointStorageClient are added, they each get their own builder here.
// ---------------------------------------------------------------------------

/** @internal */
function buildStorageControllerClient(): StorageControllerClient {
  return new StorageControllerClient(
    createHttpClient(config.storage.controllerUrl)
  );
}

// ---------------------------------------------------------------------------
// NeonSDK
// ---------------------------------------------------------------------------

/**
 * NeonSDK is the single public entry point for the self-hosted Neon Platform SDK.
 *
 * Constructing it wires the full dependency graph:
 *
 *   config
 *     └─ createHttpClient(controllerUrl)
 *           └─ StorageControllerClient
 *                 ├─ TenantService   →  sdk.tenants
 *                 └─ TimelineService →  sdk.timelines
 *
 * Usage:
 *   const sdk = new NeonSDK();
 *
 *   // Tenants (admin list — GET /control/v1/tenant)
 *   const tenants = await sdk.tenants.list();
 *   const page    = await sdk.tenants.list({ limit: 10, startAfter: "abc..." });
 *
 *   // Tenants (live pageserver state — GET /v1/tenant/:id)
 *   const tenant  = await sdk.tenants.get("abc123...");
 *
 *   // Tenants (admin describe — GET /control/v1/tenant/:id)
 *   const detail  = await sdk.tenants.describe("abc123...");
 *
 *   // Tenants (create / delete — POST|DELETE /v1/tenant)
 *   const result  = await sdk.tenants.create({ new_tenant_id: "abc123..." });
 *   await sdk.tenants.delete("abc123...");
 *
 *   // Timelines (pageserver passthrough — GET /v1/tenant/:id/timeline)
 *   const timelines = await sdk.timelines.list("abc123...");
 *
 *   // Timelines (cross-shard describe — GET /control/v1/tenant/:id/timeline/:id)
 *   const timeline  = await sdk.timelines.get("abc123...", "def456...");
 *
 *   // Timelines (create — POST /v1/tenant/:id/timeline)
 *   const created = await sdk.timelines.create("abc123...", {
 *     new_timeline_id: "def456...",
 *     pg_version: 16,
 *   });
 *
 *   // Timelines (delete — DELETE /v1/tenant/:id/timeline/:id)
 *   await sdk.timelines.delete("abc123...", "def456...");
 *
 * Extension point: adding a new Neon component follows three steps:
 *   1. Create `src/clients/<name>.client.ts` + a `build<Name>Client()` builder.
 *   2. Create `src/services/<name>.service.ts`.
 *   3. Add `readonly <name>: <NameService>` here and assign it in the constructor.
 */
export class NeonSDK {
  /** Tenant operations: list(), get(id) */
  readonly tenants: TenantService;

  /** Timeline operations: list(tenantId), get(tenantId, timelineId) */
  readonly timelines: TimelineService;

  constructor() {
    const storageController = buildStorageControllerClient();

    this.tenants = new TenantService(storageController);
    this.timelines = new TimelineService(storageController);
  }
}

// ---------------------------------------------------------------------------
// Named re-exports
// Consumers can import types and building blocks directly from the package
// root without knowing the internal folder structure. Useful for advanced
// use cases such as creating a custom service with a pre-configured client.
// ---------------------------------------------------------------------------

// Config
export { config } from "./config.js";
export type {
  SDKConfig,
  StorageConfig,
  PostgresConfig,
  MinioConfig,
} from "./config.js";

// HTTP utility
export { createHttpClient } from "./utils/http.js";

// Clients
export { StorageControllerClient } from "./clients/storage-controller.client.js";

// Services
export { TenantService } from "./services/tenant.service.js";
export { TimelineService } from "./services/timeline.service.js";

// Errors
export {
  SdkError,
  ConfigurationError,
  ApiError,
  NotFoundError,
  UnauthorizedError,
} from "./errors/index.js";

// Tenant types
export type {
  TenantId,
  TenantShardId,
  TenantInfo,
  TenantState,
  TenantConfig,
  TenantAttachmentStatus,
  PlacementPolicy,
  ShardParameters,
  ShardSchedulingPolicy,
  TenantCreateRequest,
  TenantCreateResponse,
  TenantCreateResponseShard,
  TenantDescribeResponse,
  TenantDescribeResponseShard,
} from "./types/tenant.js";

// Timeline types
export type {
  TimelineId,
  TimelineInfo,
  TimelineState,
  TimelineArchivalState,
  Lsn,
  OffloadedTimelineInfo,
  TimelinesInfoAndOffloaded,
  TimelineCreateRequest,
  TimelineCreateRequestBranch,
  TimelineCreateRequestBootstrap,
  TimelineCreateRequestImport,
  TimelineCreateResponseStorcon,
  SafekeeperInfo,
  SafekeepersInfo,
  TenantTimelineDescribeResponse,
} from "./types/timeline.js";
