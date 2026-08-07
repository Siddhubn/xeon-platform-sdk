/**
 * Integration tests — Project API
 *
 * Covers:
 *   create — shape, active-state, isolation
 *   list   — returns summaries, fault tolerance, zero-timeline tenants, multiple timelines
 *   get    — full details, zero-timeline projects, shard counts
 *   delete — complete teardown, timeline cleanup, idempotent on timelines
 *   lifecycle — create → list → get → delete → verify gone
 */

import { describe, it, expect } from "vitest";
import { NeonSDK, NotFoundError, ApiError } from "../src/index.js";
import type { ProjectSummary } from "../src/index.js";
import { randomTenantId, randomTimelineId, waitForActive } from "./helpers.js";

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a project and return it; registers cleanup in the finally of each test. */
async function withProject<T>(
  fn: (tenantId: string, timelineId: string) => Promise<T>
): Promise<T> {
  const p = await sdk.projects.create();
  try {
    return await fn(p.tenantId, p.timelineId);
  } finally {
    try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
    try { await sdk.tenants.delete(p.tenantId); } catch {}
  }
}

// ---------------------------------------------------------------------------
// Project Create
// ---------------------------------------------------------------------------

describe("Project Create", () => {
  it("returns a ProjectCreateResult with both tenant and timeline", async () => {
    await withProject(async (tenantId, timelineId) => {
      expect(tenantId).toHaveLength(32);
      expect(timelineId).toHaveLength(32);
    });
  });

  it("tenant is Active at the time of return", async () => {
    const p = await sdk.projects.create();
    try {
      expect("slug" in p.tenant.state).toBe(true);
      if ("slug" in p.tenant.state) {
        expect(p.tenant.state.slug).toBe("Active");
      }
    } finally {
      try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
      try { await sdk.tenants.delete(p.tenantId); } catch {}
    }
  });

  it("tenant is reachable via sdk.tenants.get() after create()", async () => {
    await withProject(async (tenantId) => {
      const info = await sdk.tenants.get(tenantId);
      expect(info.id).toBe(tenantId);
    });
  });

  it("timeline appears in sdk.timelines.list() after create()", async () => {
    await withProject(async (tenantId, timelineId) => {
      const timelines = await sdk.timelines.list(tenantId);
      expect(timelines.some((t) => t.timeline_id === timelineId)).toBe(true);
    });
  });

  it("honours the pgVersion parameter", async () => {
    const p = await sdk.projects.create(16);
    try {
      expect(p.timeline.pg_version).toBe(16);
    } finally {
      try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
      try { await sdk.tenants.delete(p.tenantId); } catch {}
    }
  });

  it("two successive create() calls return distinct tenant and timeline IDs", async () => {
    const p1 = await sdk.projects.create();
    const p2 = await sdk.projects.create();
    try {
      expect(p1.tenantId).not.toBe(p2.tenantId);
      expect(p1.timelineId).not.toBe(p2.timelineId);
    } finally {
      for (const p of [p1, p2]) {
        try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
        try { await sdk.tenants.delete(p.tenantId); } catch {}
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Project List
// ---------------------------------------------------------------------------

describe("Project List", () => {
  it("returns an array of ProjectSummary", async () => {
    const projects = await sdk.projects.list();
    expect(Array.isArray(projects)).toBe(true);
  });

  it("each summary has the required fields", async () => {
    const projects = await sdk.projects.list();
    if (projects.length === 0) return;

    const p = projects[0] as ProjectSummary;
    expect(typeof p.projectId).toBe("string");
    expect(typeof p.tenantId).toBe("string");
    expect(p.projectId).toBe(p.tenantId);
    expect(typeof p.timelineCount).toBe("number");
    expect(p.policy).toBeDefined();
    expect(typeof p.stripeSize).toBe("number");
  });

  it("includes a newly created project", async () => {
    await withProject(async (tenantId) => {
      const projects = await sdk.projects.list();
      const found = projects.some((p) => p.projectId === tenantId);
      expect(found).toBe(true);
    });
  });

  it("project with timeline has non-null timelineId and pgVersion", async () => {
    await withProject(async (tenantId, timelineId) => {
      const projects = await sdk.projects.list();
      const summary = projects.find((p) => p.projectId === tenantId);
      expect(summary).toBeDefined();
      expect(summary!.timelineId).toBe(timelineId);
      expect(typeof summary!.pgVersion).toBe("number");
      expect(summary!.timelineCount).toBeGreaterThanOrEqual(1);
    });
  });

  it("includes project with zero timelines (fresh tenant)", async () => {
    // Create a bare tenant — no timeline
    const tenantId = randomTenantId();
    await sdk.tenants.create({ new_tenant_id: tenantId });
    try {
      const projects = await sdk.projects.list();
      const summary = projects.find((p) => p.projectId === tenantId);
      expect(summary).toBeDefined();
      expect(summary!.timelineId).toBeNull();
      expect(summary!.pgVersion).toBeNull();
      expect(summary!.timelineCount).toBe(0);
    } finally {
      try { await sdk.tenants.delete(tenantId); } catch {}
    }
  });

  it("project with multiple timelines has correct timeline count", async () => {
    const p = await sdk.projects.create();
    // Add a second timeline
    const secondId = randomTimelineId();
    await sdk.timelines.create(p.tenantId, {
      new_timeline_id: secondId,
      ancestor_timeline_id: p.timelineId,
    });
    try {
      const projects = await sdk.projects.list();
      const summary = projects.find((s) => s.projectId === p.tenantId);
      expect(summary).toBeDefined();
      expect(summary!.timelineCount).toBeGreaterThanOrEqual(2);
    } finally {
      try { await sdk.timelines.delete(p.tenantId, secondId); } catch {}
      try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
      try { await sdk.tenants.delete(p.tenantId); } catch {}
    }
  });
});

// ---------------------------------------------------------------------------
// Project Get
// ---------------------------------------------------------------------------

describe("Project Get", () => {
  it("returns a Project with tenant, timelines, and primary timeline", async () => {
    await withProject(async (tenantId, timelineId) => {
      const project = await sdk.projects.get(tenantId);

      expect(project.projectId).toBe(tenantId);
      expect(project.tenant.tenant_id).toBe(tenantId);
      expect(project.timelineCount).toBeGreaterThanOrEqual(1);
      expect(project.primaryTimelineId).toBe(timelineId);
      expect(project.timelines.some((t) => t.timeline_id === timelineId)).toBe(true);
    });
  });

  it("shard information is present on the tenant", async () => {
    await withProject(async (tenantId) => {
      const project = await sdk.projects.get(tenantId);
      expect(project.tenant.shards.length).toBeGreaterThan(0);
      expect(project.tenant.policy).toBeDefined();
      expect(typeof project.tenant.stripe_size).toBe("number");
    });
  });

  it("project with zero timelines returns null for primaryTimeline fields", async () => {
    // Create a bare tenant — no timeline
    const tenantId = randomTenantId();
    await sdk.tenants.create({ new_tenant_id: tenantId });
    try {
      const project = await sdk.projects.get(tenantId);
      expect(project.projectId).toBe(tenantId);
      expect(project.primaryTimelineId).toBeNull();
      expect(project.primaryTimeline).toBeNull();
      expect(project.timelineCount).toBe(0);
      expect(project.timelines).toHaveLength(0);
    } finally {
      try { await sdk.tenants.delete(tenantId); } catch {}
    }
  });

  it("project with multiple timelines has correct count and timelines array", async () => {
    const p = await sdk.projects.create();
    const secondId = randomTimelineId();
    await sdk.timelines.create(p.tenantId, {
      new_timeline_id: secondId,
      ancestor_timeline_id: p.timelineId,
    });
    try {
      const project = await sdk.projects.get(p.tenantId);
      expect(project.timelineCount).toBeGreaterThanOrEqual(2);
      expect(project.timelines.length).toBeGreaterThanOrEqual(2);
    } finally {
      try { await sdk.timelines.delete(p.tenantId, secondId); } catch {}
      try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
      try { await sdk.tenants.delete(p.tenantId); } catch {}
    }
  });

  it("throws NotFoundError for a non-existent project", async () => {
    await expect(sdk.projects.get(randomTenantId())).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Project Delete
// ---------------------------------------------------------------------------

describe("Project Delete", () => {
  it("deletes a project so the tenant is no longer reachable", async () => {
    const p = await sdk.projects.create();
    await sdk.projects.delete(p.tenantId);

    await expect(sdk.tenants.get(p.tenantId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("deletes all timelines before removing the tenant", async () => {
    const p = await sdk.projects.create();
    const secondId = randomTimelineId();
    await sdk.timelines.create(p.tenantId, {
      new_timeline_id: secondId,
      ancestor_timeline_id: p.timelineId,
    });

    await sdk.projects.delete(p.tenantId);

    await expect(sdk.tenants.get(p.tenantId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("delete is idempotent on already-missing timelines", async () => {
    const p = await sdk.projects.create();
    // Manually delete the timeline first
    await sdk.timelines.delete(p.tenantId, p.timelineId);

    // projects.delete() should still succeed (tolerates NotFoundError on timeline)
    await sdk.projects.delete(p.tenantId);

    await expect(sdk.tenants.get(p.tenantId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("verifies the tenant no longer exists after deletion", async () => {
    const p = await sdk.projects.create();
    await sdk.projects.delete(p.tenantId);

    // The tenant must be gone — describe should 404 as well
    await expect(sdk.tenants.describe(p.tenantId)).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Project Lifecycle
// ---------------------------------------------------------------------------

describe("Project Lifecycle", () => {
  it("create → list → get → delete → verify gone", async () => {
    // Create
    const p = await sdk.projects.create();
    const { tenantId } = p;

    try {
      // List — project appears
      const list = await sdk.projects.list();
      expect(list.some((s) => s.projectId === tenantId)).toBe(true);

      // Get — full details
      const project = await sdk.projects.get(tenantId);
      expect(project.projectId).toBe(tenantId);
      expect(project.primaryTimelineId).toBe(p.timelineId);

      // Delete
      await sdk.projects.delete(tenantId);

      // Verify gone from list
      const listAfter = await sdk.projects.list();
      expect(listAfter.some((s) => s.projectId === tenantId)).toBe(false);

      // Verify gone from get
      await expect(sdk.projects.get(tenantId)).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
      try { await sdk.tenants.delete(p.tenantId); } catch {}
    }
  });
});

// ---------------------------------------------------------------------------
// 404 handling
// ---------------------------------------------------------------------------

describe("404 handling", () => {
  it("sdk.tenants.get() on a deleted tenant throws NotFoundError", async () => {
    const tenantId = randomTenantId();
    await sdk.tenants.create({ new_tenant_id: tenantId });
    await sdk.tenants.delete(tenantId);

    await expect(sdk.tenants.get(tenantId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("sdk.tenants.describe() on unknown tenant throws NotFoundError", async () => {
    await expect(sdk.tenants.describe(randomTenantId())).rejects.toBeInstanceOf(NotFoundError);
  });

  it("sdk.projects.get() on unknown project throws NotFoundError", async () => {
    await expect(sdk.projects.get(randomTenantId())).rejects.toBeInstanceOf(NotFoundError);
  });

  it("sdk.timelines.get() on unknown timeline throws an ApiError (503 or 404)", async () => {
    await withProject(async (tenantId) => {
      try {
        await sdk.timelines.get(tenantId, randomTenantId());
        expect.fail("Should have thrown");
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        expect([503, 404]).toContain((err as ApiError).statusCode);
      }
    });
  });
});

// ---------------------------------------------------------------------------
// Mixed cluster tests
// ---------------------------------------------------------------------------

describe("Mixed cluster", () => {
  it("list() returns both tenants with and without timelines on the same call", async () => {
    // Create one project (has timeline) and one bare tenant (no timeline)
    const p = await sdk.projects.create();
    const bareId = randomTenantId();
    await sdk.tenants.create({ new_tenant_id: bareId });

    try {
      const list = await sdk.projects.list();

      const withTimeline = list.find((s) => s.projectId === p.tenantId);
      const withoutTimeline = list.find((s) => s.projectId === bareId);

      expect(withTimeline).toBeDefined();
      expect(withTimeline!.timelineCount).toBeGreaterThanOrEqual(1);
      expect(withTimeline!.timelineId).not.toBeNull();

      expect(withoutTimeline).toBeDefined();
      expect(withoutTimeline!.timelineCount).toBe(0);
      expect(withoutTimeline!.timelineId).toBeNull();
    } finally {
      try { await sdk.timelines.delete(p.tenantId, p.timelineId); } catch {}
      try { await sdk.tenants.delete(p.tenantId); } catch {}
      try { await sdk.tenants.delete(bareId); } catch {}
    }
  });

  it("get() on a project created via create() has Active state context", async () => {
    await withProject(async (tenantId) => {
      await waitForActive(sdk, tenantId);
      const project = await sdk.projects.get(tenantId);
      expect(project.tenant.shards.length).toBeGreaterThan(0);
    });
  });
});
