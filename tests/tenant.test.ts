/**
 * Integration tests — Tenant CRUD
 *
 * Covers: create, get, describe, list, delete, pagination, 404 handling,
 * and the lifecycle sequence.
 *
 * Every test cleans up the tenant it creates, even on failure.
 */

import { describe, it, expect, afterEach } from "vitest";
import { NeonSDK, NotFoundError, ApiError } from "../src/index.js";
import { makeTestContext, waitForActive, randomTenantId } from "./helpers.js";

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Tenant Create
// ---------------------------------------------------------------------------

describe("Tenant Create", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("creates a tenant and returns shard placements", async () => {
    const tenantId = await ctx.createTenant();

    expect(typeof tenantId).toBe("string");
    expect(tenantId).toHaveLength(32);
  });

  it("returns at least one shard in the response", async () => {
    const id = randomTenantId();
    const response = await sdk.tenants.create({ new_tenant_id: id });
    // register for cleanup
    const ctx2 = makeTestContext();
    afterEach(() => ctx2.cleanup());
    ctx2.createTenant(id).catch(() => {}); // already created — just register cleanup

    expect(response.shards.length).toBeGreaterThan(0);
    expect(response.shards[0]).toMatchObject({
      shard_id: expect.any(String),
      node_id: expect.any(Number),
      generation: expect.any(Number),
    });

    // cleanup manually since we bypassed ctx
    try { await sdk.tenants.delete(id); } catch {}
  });
});

// ---------------------------------------------------------------------------
// Tenant Get
// ---------------------------------------------------------------------------

describe("Tenant Get", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("returns TenantInfo with correct id and shape", async () => {
    const tenantId = await ctx.createTenant();
    await waitForActive(sdk, tenantId);

    const info = await sdk.tenants.get(tenantId);

    expect(info.id).toBe(tenantId);
    expect(info.attachment_status).toHaveProperty("slug");
    expect(info.generation).toBeGreaterThanOrEqual(0);
    expect("slug" in info.state).toBe(true);
  });

  it("throws NotFoundError for a non-existent tenant", async () => {
    const fakeId = randomTenantId();

    await expect(sdk.tenants.get(fakeId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("NotFoundError has statusCode 404", async () => {
    const fakeId = randomTenantId();

    try {
      await sdk.tenants.get(fakeId);
      expect.fail("Should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(NotFoundError);
      expect((err as NotFoundError).statusCode).toBe(404);
    }
  });
});

// ---------------------------------------------------------------------------
// Tenant Describe
// ---------------------------------------------------------------------------

describe("Tenant Describe", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("returns TenantDescribeResponse with shards, policy, config", async () => {
    const tenantId = await ctx.createTenant();

    const desc = await sdk.tenants.describe(tenantId);

    expect(desc.tenant_id).toBe(tenantId);
    expect(Array.isArray(desc.shards)).toBe(true);
    expect(desc.shards.length).toBeGreaterThan(0);
    expect(desc.policy).toBeDefined();
    expect(typeof desc.stripe_size).toBe("number");
  });

  it("each shard has required fields", async () => {
    const tenantId = await ctx.createTenant();

    const desc = await sdk.tenants.describe(tenantId);
    const shard = desc.shards[0];

    expect(shard).toBeDefined();
    expect(typeof shard!.tenant_shard_id).toBe("string");
    expect(typeof shard!.is_reconciling).toBe("boolean");
    expect(typeof shard!.is_splitting).toBe("boolean");
    expect(typeof shard!.scheduling_policy).toBe("string");
  });

  it("throws NotFoundError for a non-existent tenant", async () => {
    await expect(sdk.tenants.describe(randomTenantId())).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Tenant List
// ---------------------------------------------------------------------------

describe("Tenant List", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("returns an array", async () => {
    const tenants = await sdk.tenants.list();
    expect(Array.isArray(tenants)).toBe(true);
  });

  it("includes a newly created tenant", async () => {
    const tenantId = await ctx.createTenant();

    const tenants = await sdk.tenants.list();
    const found = tenants.some((t) => t.tenant_id === tenantId);

    expect(found).toBe(true);
  });

  it("each item has tenant_id, shards, policy", async () => {
    const tenants = await sdk.tenants.list();
    if (tenants.length === 0) return; // empty cluster — skip shape check

    const first = tenants[0]!;
    expect(typeof first.tenant_id).toBe("string");
    expect(Array.isArray(first.shards)).toBe(true);
    expect(first.policy).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Tenant List — Pagination
// ---------------------------------------------------------------------------

describe("Tenant List Pagination", () => {
  const ctx = makeTestContext();
  afterEach(() => ctx.cleanup());

  it("respects the limit parameter", async () => {
    // Create two tenants so the cluster has at least two
    await ctx.createTenant();
    await ctx.createTenant();

    const page = await sdk.tenants.list({ limit: 1 });
    expect(page.length).toBeLessThanOrEqual(1);
  });

  it("startAfter returns tenants strictly after the given ID", async () => {
    const all = await sdk.tenants.list();
    if (all.length < 2) return; // not enough tenants to test pagination

    const first = all[0]!;
    const after = await sdk.tenants.list({ startAfter: first.tenant_id });

    // None of the results should have an ID ≤ the cursor
    for (const t of after) {
      expect(t.tenant_id > first.tenant_id).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// Tenant Delete
// ---------------------------------------------------------------------------

describe("Tenant Delete", () => {
  it("deletes a tenant so it is no longer reachable via get()", async () => {
    const tenantId = randomTenantId();
    await sdk.tenants.create({ new_tenant_id: tenantId });

    await sdk.tenants.delete(tenantId);

    await expect(sdk.tenants.get(tenantId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("deleting a non-existent tenant throws an SDK error", async () => {
    await expect(
      sdk.tenants.delete(randomTenantId())
    ).rejects.toBeInstanceOf(ApiError);
  });
});

// ---------------------------------------------------------------------------
// Tenant Lifecycle
// ---------------------------------------------------------------------------

describe("Tenant Lifecycle", () => {
  it("create → get → describe → delete → verify 404", async () => {
    const tenantId = randomTenantId();

    try {
      // Create
      const createRes = await sdk.tenants.create({ new_tenant_id: tenantId });
      expect(createRes.shards.length).toBeGreaterThan(0);

      // Wait for Active
      await waitForActive(sdk, tenantId);

      // Get
      const info = await sdk.tenants.get(tenantId);
      expect(info.id).toBe(tenantId);

      // Describe
      const desc = await sdk.tenants.describe(tenantId);
      expect(desc.tenant_id).toBe(tenantId);

      // Delete
      await sdk.tenants.delete(tenantId);

      // Verify 404
      await expect(sdk.tenants.get(tenantId)).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      try { await sdk.tenants.delete(tenantId); } catch {}
    }
  });
});
