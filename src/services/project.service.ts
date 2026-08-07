import { randomBytes } from "node:crypto";
import { NotFoundError } from "../errors/index.js";
import type { TenantService } from "./tenant.service.js";
import type { TimelineService } from "./timeline.service.js";
import type {
  TenantId,
  TenantInfo,
  TenantDescribeResponse,
  TenantAttachmentStatus,
  PlacementPolicy,
} from "../types/tenant.js";
import type {
  TimelineId,
  TimelineInfo,
  TimelineCreateResponseStorcon,
  TenantTimelineDescribeResponse,
} from "../types/timeline.js";

// ---------------------------------------------------------------------------
// Public result / model types
// ---------------------------------------------------------------------------

/**
 * The result of a successful sdk.projects.create() call.
 *
 * A Project is the pairing of one Tenant (storage) with one Bootstrap Timeline
 * (the initial Postgres branch). Both are created atomically — if timeline
 * creation fails the tenant is automatically removed so no orphan exists.
 */
export interface ProjectCreateResult {
  /** The 32-character hex tenant identifier. */
  readonly tenantId: TenantId;
  /** Live pageserver state of the created tenant. */
  readonly tenant: TenantInfo;
  /** The 32-character hex timeline identifier. */
  readonly timelineId: TimelineId;
  /** Storage Controller response from the timeline creation. */
  readonly timeline: TimelineCreateResponseStorcon;
}

/**
 * A lightweight summary of a Project, returned by sdk.projects.list().
 *
 * Derived from TenantDescribeResponse (admin surface) and the tenant's
 * timeline list. The primary timeline is the first timeline returned by
 * sdk.timelines.list(); for newly created projects this is the Bootstrap
 * timeline.
 *
 * Tenants with no timelines are included with timelineId and pgVersion as null.
 */
export interface ProjectSummary {
  /** Project ID — same as the underlying Tenant ID. */
  readonly projectId: TenantId;
  readonly tenantId: TenantId;
  /** ID of the primary (first) timeline, or null if none exists. */
  readonly timelineId: TimelineId | null;
  /** Current attachment status from the administrative surface. */
  readonly attachmentStatus: TenantAttachmentStatus | null;
  /** Live Postgres major version from the primary timeline, or null. */
  readonly pgVersion: number | null;
  /** Total number of timelines owned by this project. */
  readonly timelineCount: number;
  /** Physical size of all layer files across shards (bytes), or null if unavailable. */
  readonly physicalSize: number | null;
  /** Placement policy for the tenant. */
  readonly policy: PlacementPolicy;
  /** Stripe size for sharded tenants. */
  readonly stripeSize: number;
}

/**
 * Full project details returned by sdk.projects.get(projectId).
 *
 * Combines the administrative tenant description with per-shard timeline
 * detail for the primary timeline (or null if the project has no timelines).
 */
export interface Project {
  /** Project ID — same as the underlying Tenant ID. */
  readonly projectId: TenantId;
  /** Full administrative description of the underlying tenant. */
  readonly tenant: TenantDescribeResponse;
  /** Cross-shard description of the primary timeline, or null if none exists. */
  readonly primaryTimeline: TenantTimelineDescribeResponse | null;
  /** ID of the primary timeline, or null if none exists. */
  readonly primaryTimelineId: TimelineId | null;
  /** Total number of timelines. */
  readonly timelineCount: number;
  /** All timelines (shard-zero view). */
  readonly timelines: readonly TimelineInfo[];
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function generateId(): string {
  return randomBytes(16).toString("hex");
}

/**
 * Polls tenants.get() until the tenant state slug is "Active".
 *
 * The Storage Controller transitions a tenant through Attaching → Activating →
 * Active after creation. Creating a Bootstrap timeline before the tenant is
 * Active will fail, so we wait here.
 */
async function waitUntilActive(
  tenants: TenantService,
  tenantId: TenantId,
  intervalMs = 500,
  timeoutMs = 30_000
): Promise<TenantInfo> {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const info = await tenants.get(tenantId);
    const state = info.state;

    if ("slug" in state && state.slug === "Active") {
      return info;
    }
    if ("slug" in state && state.slug === "Stopping") {
      throw new Error(
        `Tenant ${tenantId} entered Stopping state while waiting for Active.`
      );
    }
    if (!("slug" in state)) {
      const broken = state as { Broken: { reason: string } };
      throw new Error(`Tenant ${tenantId} is Broken: ${broken.Broken.reason}`);
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `Tenant ${tenantId} did not become Active within ${timeoutMs} ms. ` +
          `Last observed state: ${JSON.stringify(state)}`
      );
    }

    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
  }
}

// ---------------------------------------------------------------------------
// ProjectService
// ---------------------------------------------------------------------------

/**
 * Higher-level service that orchestrates Tenant + Timeline operations as the
 * "Project" abstraction.
 *
 * Responsibility: composite operations built on top of TenantService and
 * TimelineService. No HTTP logic lives here — all network calls are delegated
 * to the injected services.
 *
 * ## What is a Project?
 *
 *   Tenant   → storage unit — holds all page data for one logical database cluster
 *   Timeline → branch       — a point-in-time history of WAL records
 *   Project  → Tenant + Bootstrap Timeline (the root branch)
 *
 * ## Methods
 *
 *   create()          — create Tenant + Bootstrap Timeline atomically
 *   list()            — list all projects (all tenants + their timelines)
 *   get(projectId)    — get full project details (tenant describe + timeline)
 *   delete(projectId) — delete all timelines then the tenant
 *
 * ## Failure handling for create()
 *
 * If the Bootstrap Timeline creation fails after the Tenant was already
 * created, the Tenant is automatically deleted to prevent orphan storage
 * units.
 *
 * ## Fault tolerance for list()
 *
 * If a single tenant's timeline fetch fails, that tenant is still included in
 * the result with timelineCount = 0 and timelineId = null. The error is
 * swallowed so one broken tenant does not prevent the rest from being returned.
 */
export class ProjectService {
  constructor(
    private readonly tenants: TenantService,
    private readonly timelines: TimelineService
  ) {}

  // ---------------------------------------------------------------------------
  // Create
  // ---------------------------------------------------------------------------

  /**
   * Creates a new Project: one Tenant and one Bootstrap Timeline.
   *
   * Workflow:
   *   1. Generate random IDs for tenant and timeline.
   *   2. Create the tenant (POST /v1/tenant).
   *   3. Poll GET /v1/tenant/:id until state becomes Active.
   *   4. Create a Bootstrap timeline (POST /v1/tenant/:id/timeline).
   *   5. Return { tenantId, tenant, timelineId, timeline }.
   *
   * On step 3 or 4 failure the created tenant is automatically deleted.
   *
   * @param pgVersion - Postgres major version (default: 16).
   */
  async create(pgVersion = 17): Promise<ProjectCreateResult> {
    const tenantId = generateId();
    const timelineId = generateId();

    await this.tenants.create({ new_tenant_id: tenantId });

    let tenant: TenantInfo;
    try {
      tenant = await waitUntilActive(this.tenants, tenantId);
    } catch (err) {
      try { await this.tenants.delete(tenantId); } catch {}
      throw err;
    }

    let timeline: TimelineCreateResponseStorcon;
    try {
      timeline = await this.timelines.create(tenantId, {
        new_timeline_id: timelineId,
        pg_version: pgVersion,
      });
    } catch (err) {
      try { await this.tenants.delete(tenantId); } catch {}
      throw err;
    }

    return { tenantId, tenant, timelineId, timeline };
  }

  // ---------------------------------------------------------------------------
  // List
  // ---------------------------------------------------------------------------

  /**
   * Lists all projects on the cluster.
   *
   * Calls GET /control/v1/tenant to enumerate tenants, then probes every
   * tenant's timeline list concurrently. Faults on individual tenants are
   * swallowed so one unreachable tenant does not fail the entire request.
   *
   * Returns a ProjectSummary[] where each summary includes:
   *   - projectId / tenantId
   *   - primary timeline ID (first timeline, or null)
   *   - timeline count
   *   - pg_version from the primary timeline (or null)
   *   - placement policy, stripe size, physical size
   */
  async list(): Promise<ProjectSummary[]> {
    const tenantDescriptions = await this.tenants.list();

    // Probe all tenants concurrently — tolerate individual failures
    const summaries = await Promise.all(
      tenantDescriptions.map(async (desc): Promise<ProjectSummary> => {
        let tlList: TimelineInfo[] = [];
        try {
          tlList = await this.timelines.list(desc.tenant_id);
        } catch {
          // Swallow — tenant may not be fully attached yet; return partial summary
        }

        const primary = tlList[0] ?? null;

        // Derive attachment status: attached if shard-zero has a node attached
        const firstShard = desc.shards[0];
        const attachmentStatus: TenantAttachmentStatus | null =
          firstShard !== undefined
            ? firstShard.node_attached !== null
              ? { slug: "attached" }
              : { slug: "maybe" }
            : null;

        return {
          projectId: desc.tenant_id,
          tenantId: desc.tenant_id,
          timelineId: primary?.timeline_id ?? null,
          attachmentStatus,
          pgVersion: primary?.pg_version ?? null,
          timelineCount: tlList.length,
          physicalSize: null, // not available at list level without extra describe calls
          policy: desc.policy,
          stripeSize: desc.stripe_size,
        };
      })
    );

    return summaries;
  }

  // ---------------------------------------------------------------------------
  // Get
  // ---------------------------------------------------------------------------

  /**
   * Returns full project details for a given project ID.
   *
   * Calls:
   *   1. GET /control/v1/tenant/:id  — full tenant description
   *   2. GET /v1/tenant/:id/timeline — timeline list
   *   3. GET /control/v1/tenant/:id/timeline/:id — cross-shard describe of primary
   *
   * Steps 2 and 3 run sequentially (3 depends on 1's result). If the project
   * has no timelines, primaryTimeline and primaryTimelineId are null.
   *
   * @param projectId - The 32-character hex project/tenant identifier.
   */
  async get(projectId: TenantId): Promise<Project> {
    // Steps 1 and 2 can run in parallel — describe needs only the ID,
    // timeline list also only needs the ID
    const [tenantDesc, tlList] = await Promise.all([
      this.tenants.describe(projectId),
      this.timelines.list(projectId),
    ]);

    const primaryTimelineId = tlList[0]?.timeline_id ?? null;

    let primaryTimeline: TenantTimelineDescribeResponse | null = null;
    if (primaryTimelineId !== null) {
      try {
        primaryTimeline = await this.timelines.get(projectId, primaryTimelineId);
      } catch {
        // If cross-shard describe fails (e.g. 503 from the controller), degrade
        // gracefully — return null rather than failing the whole get()
      }
    }

    return {
      projectId,
      tenant: tenantDesc,
      primaryTimeline,
      primaryTimelineId,
      timelineCount: tlList.length,
      timelines: tlList,
    };
  }

  // ---------------------------------------------------------------------------
  // Delete
  // ---------------------------------------------------------------------------

  /**
   * Deletes a project and all its associated data. Irreversible.
   *
   * Workflow:
   *   1. List all timelines for the project.
   *   2. Delete every timeline concurrently (NotFoundError is tolerated).
   *   3. Delete the tenant.
   *   4. Verify the tenant no longer exists (throws if it does).
   *
   * Throws if the tenant cannot ultimately be deleted.
   *
   * @param projectId - The 32-character hex project/tenant identifier.
   */
  async delete(projectId: TenantId): Promise<void> {
    // Step 1 — list timelines (tolerates empty list)
    let timelineIds: TimelineId[] = [];
    try {
      const tls = await this.timelines.list(projectId);
      timelineIds = tls.map((t) => t.timeline_id);
    } catch {
      // If listing fails the tenant may have no pageserver — proceed with deletion
    }

    // Step 2 — delete all timelines concurrently, tolerating NotFoundError
    await Promise.all(
      timelineIds.map(async (tlId) => {
        try {
          await this.timelines.delete(projectId, tlId);
        } catch (err) {
          if (err instanceof NotFoundError) return; // already gone
          throw err;
        }
      })
    );

    // Step 3 — delete the tenant
    await this.tenants.delete(projectId);

    // Step 4 — verify deletion
    try {
      await this.tenants.get(projectId);
      // If get() succeeds, the tenant still exists — this should not happen
      throw new Error(
        `Tenant ${projectId} still exists after deletion.`
      );
    } catch (err) {
      if (err instanceof NotFoundError) return; // expected — deletion confirmed
      throw err;
    }
  }
}
