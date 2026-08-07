/**
 * Shared helpers for integration tests.
 *
 * Every helper that creates a resource registers it for cleanup so tests
 * cannot leave orphans even when they fail mid-way.
 *
 * Usage pattern in tests:
 *
 *   const ctx = makeTestContext();
 *   afterEach(() => ctx.cleanup());
 *
 *   it("...", async () => {
 *     const tenantId = await ctx.createTenant();
 *     ...
 *   });
 */

import { randomBytes } from "node:crypto";
import { NeonSDK } from "../src/index.js";
import type { TenantId, TimelineId } from "../src/index.js";

// ---------------------------------------------------------------------------
// Shared SDK instance
// ---------------------------------------------------------------------------

export function getSdk(): NeonSDK {
  return new NeonSDK();
}

// ---------------------------------------------------------------------------
// ID generation
// ---------------------------------------------------------------------------

export function randomTenantId(): TenantId {
  return randomBytes(16).toString("hex");
}

export function randomTimelineId(): TimelineId {
  return randomBytes(16).toString("hex");
}

// ---------------------------------------------------------------------------
// Test context — tracks created resources and cleans them up
// ---------------------------------------------------------------------------

export interface TestContext {
  /** Create a tenant, register it for automatic cleanup, return its ID. */
  createTenant(id?: TenantId): Promise<TenantId>;
  /** Create a timeline for a tenant, register for cleanup, return its ID. */
  createTimeline(tenantId: TenantId, timelineId?: TimelineId): Promise<TimelineId>;
  /** Delete all created resources in reverse order. Ignores 404 errors. */
  cleanup(): Promise<void>;
}

export function makeTestContext(): TestContext {
  const sdk = getSdk();

  // Stack of cleanup actions registered in creation order.
  // cleanup() runs them in reverse (LIFO) — timelines before their tenant.
  const cleanupStack: Array<() => Promise<void>> = [];

  return {
    async createTenant(id?: TenantId): Promise<TenantId> {
      const tenantId = id ?? randomTenantId();
      await sdk.tenants.create({ new_tenant_id: tenantId });
      cleanupStack.push(async () => {
        try {
          await sdk.tenants.delete(tenantId);
        } catch {
          // Already deleted or never fully created — ignore
        }
      });
      return tenantId;
    },

    async createTimeline(tenantId: TenantId, timelineId?: TimelineId): Promise<TimelineId> {
      const tlId = timelineId ?? randomTimelineId();
      await sdk.timelines.create(tenantId, { new_timeline_id: tlId, pg_version: 16 });
      cleanupStack.push(async () => {
        try {
          await sdk.timelines.delete(tenantId, tlId);
        } catch {
          // Already deleted — ignore
        }
      });
      return tlId;
    },

    async cleanup(): Promise<void> {
      // Run in reverse so timelines are deleted before their parent tenant
      const actions = cleanupStack.splice(0).reverse();
      for (const action of actions) {
        await action();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Active-state polling (mirrors ProjectService.waitUntilActive)
// ---------------------------------------------------------------------------

/**
 * Polls sdk.tenants.get() until the tenant reaches Active state.
 * Used in tests that create a tenant manually and then need it to be
 * Active before creating a timeline.
 */
export async function waitForActive(
  sdk: NeonSDK,
  tenantId: TenantId,
  timeoutMs = 30_000,
  intervalMs = 500
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const info = await sdk.tenants.get(tenantId);
    const state = info.state;
    if ("slug" in state && state.slug === "Active") return;
    if (Date.now() >= deadline) {
      throw new Error(
        `Tenant ${tenantId} did not reach Active within ${timeoutMs}ms. ` +
          `Last state: ${JSON.stringify(state)}`
      );
    }
    await new Promise<void>((r) => setTimeout(r, intervalMs));
  }
}
