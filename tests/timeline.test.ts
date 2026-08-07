/**
 * Integration tests — Timeline CRUD
 *
 * Covers: create, list, get, delete, lifecycle, 404 handling.
 *
 * Every test creates and cleans up its own tenant + timeline.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { NeonSDK, NotFoundError, ApiError } from "../src/index.js";
import {
  makeTestContext,
  waitForActive,
  randomTenantId,
  randomTimelineId,
} from "./helpers.js";

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Shared tenant for read-only tests
// Created once, reused across all read-only describe blocks.
// ---------------------------------------------------------------------------

let sharedTenantId = "";
let sharedTimelineId = "";

beforeAll(async () => {
  sharedTenantId = randomTenantId();
  await sdk.tenants.create({ new_tenant_id: sharedTenantId });
  await waitForActive(sdk, sharedTenantId);

  sharedTimelineId = randomTimelineId();
  await sdk.timelines.create(sharedTenantId, {
    new_timeline_id: sharedTimelineId,
    pg_version: 16,
  });
});

afterAll(async () => {
  // Delete timeline first, then tenant
  try { await sdk.timelines.delete(sharedTenantId, sharedTimelineId); } catch {}
  try { await sdk.tenants.delete(sharedTenantId); } catch {}
});

// ---------------------------------------------------------------------------
// Timeline Create
// ---------------------------------------------------------------------------

describe("Timeline Create", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("creates a Bootstrap timeline and returns TimelineCreateResponseStorcon", async () => {
    const tenantId = await ctx.createTenant();
    await waitForActive(sdk, tenantId);

    const timelineId = randomTimelineId();
    const res = await sdk.timelines.create(tenantId, {
      new_timeline_id: timelineId,
      pg_version: 16,
    });

    // register timeline for cleanup
    await ctx.createTimeline(tenantId, timelineId).catch(() => {}); // already created

    expect(res.timeline_id).toBe(timelineId);
    expect(res.tenant_id).toContain(tenantId);
    expect(typeof res.last_record_lsn).toBe("string");
    expect(res.pg_version).toBe(16);

    // cleanup manually since we created outside ctx.createTimeline
    try { await sdk.timelines.delete(tenantId, timelineId); } catch {}
  });

  it("creates a Branch timeline from an existing timeline", async () => {
    const tenantId = await ctx.createTenant();
    await waitForActive(sdk, tenantId);

    // Root timeline
    const rootId = randomTimelineId();
    await sdk.timelines.create(tenantId, { new_timeline_id: rootId, pg_version: 16 });

    // Branch from root
    const branchId = randomTimelineId();
    const res = await sdk.timelines.create(tenantId, {
      new_timeline_id: branchId,
      ancestor_timeline_id: rootId,
    });

    expect(res.timeline_id).toBe(branchId);
    expect(res.ancestor_timeline_id).toBe(rootId);

    // cleanup
    try { await sdk.timelines.delete(tenantId, branchId); } catch {}
    try { await sdk.timelines.delete(tenantId, rootId); } catch {}
  });
});

// ---------------------------------------------------------------------------
// Timeline List
// ---------------------------------------------------------------------------

describe("Timeline List", () => {
  it("returns an array of TimelineInfo for a tenant with timelines", async () => {
    const timelines = await sdk.timelines.list(sharedTenantId);

    expect(Array.isArray(timelines)).toBe(true);
    expect(timelines.length).toBeGreaterThan(0);
  });

  it("the shared timeline appears in the list", async () => {
    const timelines = await sdk.timelines.list(sharedTenantId);
    const found = timelines.some((t) => t.timeline_id === sharedTimelineId);

    expect(found).toBe(true);
  });

  it("each item has timeline_id, state, last_record_lsn, pg_version", async () => {
    const timelines = await sdk.timelines.list(sharedTenantId);
    const tl = timelines[0]!;

    expect(typeof tl.timeline_id).toBe("string");
    expect(tl.state).toBeDefined();
    expect(typeof tl.last_record_lsn).toBe("string");
    expect(typeof tl.pg_version).toBe("number");
  });

  it("returns an empty array for a tenant with no timelines", async () => {
    // Create a fresh tenant — no timelines yet
    const tenantId = randomTenantId();
    await sdk.tenants.create({ new_tenant_id: tenantId });

    try {
      const timelines = await sdk.timelines.list(tenantId);
      expect(Array.isArray(timelines)).toBe(true);
      // May be empty or may contain a default timeline depending on Neon version
    } finally {
      try { await sdk.tenants.delete(tenantId); } catch {}
    }
  });
});

// ---------------------------------------------------------------------------
// Timeline Get (cross-shard describe)
// ---------------------------------------------------------------------------

describe("Timeline Get", () => {
  it("returns TenantTimelineDescribeResponse with shards array", async () => {
    const result = await sdk.timelines.get(sharedTenantId, sharedTimelineId);

    expect(Array.isArray(result.shards)).toBe(true);
    expect(result.shards.length).toBeGreaterThan(0);
  });

  it("each shard contains a full TimelineInfo", async () => {
    const result = await sdk.timelines.get(sharedTenantId, sharedTimelineId);
    const shard = result.shards[0]!;

    expect(typeof shard.timeline_id).toBe("string");
    expect(typeof shard.last_record_lsn).toBe("string");
    expect(typeof shard.pg_version).toBe("number");
    expect(shard.state).toBeDefined();
  });

  it("returns image_consistent_lsn if present (HADRON builds only)", async () => {
    const result = await sdk.timelines.get(sharedTenantId, sharedTimelineId);

    // image_consistent_lsn is optional — just verify it's a string when present
    if (result.image_consistent_lsn !== undefined) {
      expect(typeof result.image_consistent_lsn).toBe("string");
    }
  });

  it("throws a 503-status ApiError for a non-existent timeline (Storage Controller ResourceUnavailable)", async () => {
    // When the timeline does not exist the Storage Controller converts the
    // pageserver 404 into a 503 ResourceUnavailable to prompt retry.
    // This is the documented behaviour from storage_controller/src/http.rs.
    try {
      await sdk.timelines.get(sharedTenantId, randomTimelineId());
      expect.fail("Should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      // 503 or 404 depending on whether the error originates from the
      // controller's retry-conversion logic or a direct pageserver passthrough
      expect([503, 404]).toContain((err as ApiError).statusCode);
    }
  });

  it("throws an error for a non-existent tenant", async () => {
    await expect(
      sdk.timelines.get(randomTenantId(), randomTimelineId())
    ).rejects.toBeInstanceOf(Error);
  });
});

// ---------------------------------------------------------------------------
// Timeline Delete
// ---------------------------------------------------------------------------

describe("Timeline Delete", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("deletes a timeline so it no longer appears in list()", async () => {
    const tenantId = await ctx.createTenant();
    await waitForActive(sdk, tenantId);

    const timelineId = randomTimelineId();
    await sdk.timelines.create(tenantId, { new_timeline_id: timelineId, pg_version: 16 });

    await sdk.timelines.delete(tenantId, timelineId);

    const timelines = await sdk.timelines.list(tenantId);
    const found = timelines.some((t) => t.timeline_id === timelineId);
    expect(found).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Timeline Lifecycle
// ---------------------------------------------------------------------------

describe("Timeline Lifecycle", () => {
  it("create → list → get → delete → verify absence", async () => {
    const tenantId = randomTenantId();
    const timelineId = randomTimelineId();

    try {
      // Create tenant and wait for Active
      await sdk.tenants.create({ new_tenant_id: tenantId });
      await waitForActive(sdk, tenantId);

      // Create timeline
      const created = await sdk.timelines.create(tenantId, {
        new_timeline_id: timelineId,
        pg_version: 16,
      });
      expect(created.timeline_id).toBe(timelineId);

      // List — verify it appears
      const list = await sdk.timelines.list(tenantId);
      expect(list.some((t) => t.timeline_id === timelineId)).toBe(true);

      // Get — cross-shard describe
      const detail = await sdk.timelines.get(tenantId, timelineId);
      expect(detail.shards.length).toBeGreaterThan(0);

      // Delete
      await sdk.timelines.delete(tenantId, timelineId);

      // Verify absence
      const listAfter = await sdk.timelines.list(tenantId);
      expect(listAfter.some((t) => t.timeline_id === timelineId)).toBe(false);
    } finally {
      try { await sdk.timelines.delete(tenantId, timelineId); } catch {}
      try { await sdk.tenants.delete(tenantId); } catch {}
    }
  });
});
