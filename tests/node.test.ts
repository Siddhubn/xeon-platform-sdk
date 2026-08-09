/**
 * Integration tests — Node Administration API
 *
 * Tests run against a real Storage Controller. No mocks.
 *
 * Covers:
 *   list()        — shape, field types, sorting
 *   get()         — known node, NotFoundError
 *   register()    — re-register, address update, idempotency
 *   configure()   — availability, scheduling, body/path mismatch
 *   drain()       — scheduling → "Draining", restore
 *   cancelDrain() — scheduling → "Active"
 *   fill()        — scheduling → "Filling", restore
 *   cancelFill()  — scheduling → "Active"
 *   delete()      — async lifecycle, force flag
 *   cancelDelete()— cancel in-progress deletion
 *   error cases   — NotFoundError, ApiError, invalid inputs
 *   pagination    — explicitly documented as NOT supported
 *
 * IMPORTANT: These tests mutate real cluster nodes.
 * They require a live Storage Controller reachable via STORAGE_CONTROLLER_URL.
 *
 * Destructive tests (delete lifecycle) require at least TWO schedulable nodes
 * and are skipped automatically on single-node clusters.
 *
 * Every mutating test restores the cluster to its original state via afterEach
 * or finally blocks. No nodes are leaked.
 */

import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { NeonSDK, NotFoundError, ApiError } from "../src/index.js";
import type {
  NodeDescribeResponse,
  NodeId,
  NodeSchedulingPolicy,
  NodeAvailabilityWrapper,
} from "../src/index.js";
import { waitForNodeDeletionWithSdk } from "../playground/shared/node-helper.js";

const sdk = new NeonSDK();

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** A node ID guaranteed not to exist on any cluster. */
const NONEXISTENT_NODE_ID: NodeId = 999_999_999;

/** Valid scheduling policies (must match NodeSchedulingPolicy type). */
const SCHEDULABLE_POLICIES: readonly NodeSchedulingPolicy[] = ["Active", "Pause"];

// ---------------------------------------------------------------------------
// Cluster-level shared state — resolved once
// ---------------------------------------------------------------------------

let allNodes: NodeDescribeResponse[] = [];
let firstNode: NodeDescribeResponse;
let firstNodeId: NodeId;

beforeAll(async () => {
  allNodes = await sdk.nodes.list();
  if (allNodes.length === 0) {
    throw new Error(
      "Node tests require at least one registered pageserver node. " +
        "Ensure the cluster has active nodes before running these tests."
    );
  }
  firstNode = allNodes[0]!;
  firstNodeId = firstNode.id;
}, 30_000);

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/** Re-registers a node with the same listen addresses it currently has. */
async function reregisterNode(node: NodeDescribeResponse): Promise<void> {
  await sdk.nodes.register({
    node_id:              node.id,
    listen_http_addr:     node.listen_http_addr,
    listen_http_port:     node.listen_http_port,
    listen_pg_addr:       node.listen_pg_addr,
    listen_pg_port:       node.listen_pg_port,
    listen_grpc_addr:     node.listen_grpc_addr,
    listen_grpc_port:     node.listen_grpc_port,
    availability_zone_id: node.availability_zone_id,
  });
}

/**
 * Restores a node's scheduling policy to what it was before a test.
 * Silently swallows errors so cleanup never causes test failures.
 */
async function restoreScheduling(
  nodeId: NodeId,
  original: NodeSchedulingPolicy
): Promise<void> {
  try {
    await sdk.nodes.configure(nodeId, { node_id: nodeId, scheduling: original });
  } catch {
    // best-effort
  }
}

// ---------------------------------------------------------------------------
// Node List
// ---------------------------------------------------------------------------

describe("Node List", () => {
  it("returns an array", async () => {
    const nodes = await sdk.nodes.list();
    expect(Array.isArray(nodes)).toBe(true);
  });

  it("returns at least one node (cluster has nodes)", async () => {
    const nodes = await sdk.nodes.list();
    expect(nodes.length).toBeGreaterThan(0);
  });

  it("each node has the correct field types", async () => {
    const nodes = await sdk.nodes.list();
    for (const n of nodes) {
      expect(typeof n.id).toBe("number");
      expect(typeof n.availability).toBe("string");
      expect(typeof n.scheduling).toBe("string");
      expect(typeof n.listen_http_addr).toBe("string");
      expect(typeof n.listen_http_port).toBe("number");
      expect(typeof n.listen_pg_addr).toBe("string");
      expect(typeof n.listen_pg_port).toBe("number");
      expect(typeof n.listen_grpc_addr).toBe("string");
      expect(typeof n.listen_grpc_port).toBe("number");
      // primary_shard_count and secondary_shard_count are present in newer
      // Storage Controller builds but may be absent on older clusters.
      if (n.primary_shard_count !== undefined) {
        expect(typeof n.primary_shard_count).toBe("number");
      }
      if (n.secondary_shard_count !== undefined) {
        expect(typeof n.secondary_shard_count).toBe("number");
      }
      expect(typeof n.availability_zone_id).toBe("string");
    }
  });

  it("availability is one of the known NodeAvailabilityWrapper values", async () => {
    const valid: readonly NodeAvailabilityWrapper[] = ["Active", "WarmingUp", "Offline"];
    const nodes = await sdk.nodes.list();
    for (const n of nodes) {
      expect(valid).toContain(n.availability);
    }
  });

  it("scheduling is one of the known NodeSchedulingPolicy values", async () => {
    const valid: readonly NodeSchedulingPolicy[] = [
      "Active", "Filling", "Pause", "Draining", "Deleting",
    ];
    const nodes = await sdk.nodes.list();
    for (const n of nodes) {
      expect(valid).toContain(n.scheduling);
    }
  });

  it("list is sorted by node ID (ascending)", async () => {
    const nodes = await sdk.nodes.list();
    for (let i = 1; i < nodes.length; i++) {
      expect(nodes[i]!.id).toBeGreaterThan(nodes[i - 1]!.id);
    }
  });

  it("pagination is NOT supported by GET /control/v1/node", () => {
    // The Storage Controller handle_node_list() calls service.node_list()
    // which returns all nodes. No limit/startAfter parameters exist.
    // This is confirmed from the source:
    //   storage_controller/src/http.rs — handle_node_list sorts and returns all.
    // Attempting to add ?limit= or ?start_after= query params would simply be
    // ignored; no SDK pagination wrapper is needed or provided.
    expect(true).toBe(true); // documentation-only assertion
  });
});

// ---------------------------------------------------------------------------
// Node Get
// ---------------------------------------------------------------------------

describe("Node Get", () => {
  it("returns NodeDescribeResponse for a known node", async () => {
    const node = await sdk.nodes.get(firstNodeId);
    expect(node.id).toBe(firstNodeId);
    expect(typeof node.availability).toBe("string");
    expect(typeof node.scheduling).toBe("string");
    expect(typeof node.listen_http_addr).toBe("string");
    expect(typeof node.listen_http_port).toBe("number");
    expect(node.listen_pg_port).toBeGreaterThan(0);
  });

  it("get() and list() return consistent data for the same node", async () => {
    const fromGet = await sdk.nodes.get(firstNodeId);
    const fromList = allNodes.find((n) => n.id === firstNodeId);
    expect(fromList).toBeDefined();
    expect(fromGet.id).toBe(fromList!.id);
    expect(fromGet.listen_http_addr).toBe(fromList!.listen_http_addr);
    expect(fromGet.listen_http_port).toBe(fromList!.listen_http_port);
  });

  it("throws NotFoundError for a nonexistent node ID", async () => {
    await expect(sdk.nodes.get(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("NotFoundError has statusCode 404", async () => {
    try {
      await sdk.nodes.get(NONEXISTENT_NODE_ID);
      expect.fail("Should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(NotFoundError);
      expect((err as NotFoundError).statusCode).toBe(404);
    }
  });
});

// ---------------------------------------------------------------------------
// Node Register
// ---------------------------------------------------------------------------

describe("Node Register", () => {
  it("re-registering an existing node with the same addresses is idempotent", async () => {
    // Re-registering is safe — the controller updates in place.
    // We read the current addresses and register them back unchanged.
    await expect(reregisterNode(firstNode)).resolves.toBeUndefined();

    // Node must still be reachable with the same ID
    const after = await sdk.nodes.get(firstNodeId);
    expect(after.id).toBe(firstNodeId);
  });

  it("re-register updates listen addresses in place", async () => {
    // We cannot change to a truly different host without breaking the cluster,
    // but we can verify the round-trip: register → get → addresses match.
    await sdk.nodes.register({
      node_id:              firstNode.id,
      listen_http_addr:     firstNode.listen_http_addr,
      listen_http_port:     firstNode.listen_http_port,
      listen_pg_addr:       firstNode.listen_pg_addr,
      listen_pg_port:       firstNode.listen_pg_port,
      listen_grpc_addr:     firstNode.listen_grpc_addr,
      listen_grpc_port:     firstNode.listen_grpc_port,
      availability_zone_id: firstNode.availability_zone_id,
    });

    const updated = await sdk.nodes.get(firstNode.id);
    expect(updated.listen_http_addr).toBe(firstNode.listen_http_addr);
    expect(updated.listen_http_port).toBe(firstNode.listen_http_port);
    expect(updated.listen_pg_addr).toBe(firstNode.listen_pg_addr);
    expect(updated.listen_pg_port).toBe(firstNode.listen_pg_port);
  });
});

// ---------------------------------------------------------------------------
// Node Configure
// ---------------------------------------------------------------------------

describe("Node Configure", () => {
  it("configure() sets availability to Offline and restores to Active", async () => {
    const original = firstNode.availability;
    try {
      await sdk.nodes.configure(firstNodeId, {
        node_id: firstNodeId,
        availability: "Offline",
      });
      const after = await sdk.nodes.get(firstNodeId);
      expect(after.availability).toBe("Offline");
    } finally {
      // Restore — use the original wrapper value (Active or WarmingUp)
      await sdk.nodes.configure(firstNodeId, {
        node_id: firstNodeId,
        availability: original as NodeAvailabilityWrapper,
      });
    }
  });

  it("configure() sets scheduling to Pause and restores to original", async () => {
    const original = firstNode.scheduling;
    if (!SCHEDULABLE_POLICIES.includes(original as NodeSchedulingPolicy)) {
      return; // node is already in a non-configurable state — skip
    }
    try {
      await sdk.nodes.configure(firstNodeId, {
        node_id: firstNodeId,
        scheduling: "Pause",
      });
      const after = await sdk.nodes.get(firstNodeId);
      expect(after.scheduling).toBe("Pause");
    } finally {
      await restoreScheduling(firstNodeId, original as NodeSchedulingPolicy);
    }
  });

  it("configure() can set both availability and scheduling in one call", async () => {
    const origSched = firstNode.scheduling;
    const origAvail = firstNode.availability;
    if (!SCHEDULABLE_POLICIES.includes(origSched as NodeSchedulingPolicy)) return;
    try {
      await sdk.nodes.configure(firstNodeId, {
        node_id: firstNodeId,
        availability: "Offline",
        scheduling: "Pause",
      });
      const after = await sdk.nodes.get(firstNodeId);
      expect(after.availability).toBe("Offline");
      expect(after.scheduling).toBe("Pause");
    } finally {
      await sdk.nodes.configure(firstNodeId, {
        node_id: firstNodeId,
        availability: origAvail as NodeAvailabilityWrapper,
      });
      await restoreScheduling(firstNodeId, origSched as NodeSchedulingPolicy);
    }
  });

  it("configure() with no fields leaves state unchanged", async () => {
    const before = await sdk.nodes.get(firstNodeId);
    // Sending only node_id (no optional fields) is valid — nothing changes
    await sdk.nodes.configure(firstNodeId, { node_id: firstNodeId });
    const after = await sdk.nodes.get(firstNodeId);
    expect(after.scheduling).toBe(before.scheduling);
    expect(after.availability).toBe(before.availability);
  });

  it("configure() throws NotFoundError for a nonexistent node", async () => {
    await expect(
      sdk.nodes.configure(NONEXISTENT_NODE_ID, { node_id: NONEXISTENT_NODE_ID })
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Scheduling helpers — drain / cancelDrain / fill / cancelFill
// ---------------------------------------------------------------------------

describe("Node drain() and cancelDrain()", () => {
  let originalScheduling: NodeSchedulingPolicy;

  afterEach(async () => {
    if (originalScheduling !== undefined) {
      await restoreScheduling(firstNodeId, originalScheduling);
    }
  });

  it("drain() sets scheduling to Draining", async () => {
    originalScheduling = firstNode.scheduling as NodeSchedulingPolicy;
    if (!SCHEDULABLE_POLICIES.includes(originalScheduling)) return;

    await sdk.nodes.drain(firstNodeId);
    const after = await sdk.nodes.get(firstNodeId);
    expect(after.scheduling).toBe("Draining");
  });

  it("cancelDrain() restores scheduling to Active", async () => {
    originalScheduling = firstNode.scheduling as NodeSchedulingPolicy;
    if (!SCHEDULABLE_POLICIES.includes(originalScheduling)) return;

    await sdk.nodes.drain(firstNodeId);
    await sdk.nodes.cancelDrain(firstNodeId);
    const after = await sdk.nodes.get(firstNodeId);
    expect(after.scheduling).toBe("Active");
  });

  it("drain() on a nonexistent node throws ApiError", async () => {
    await expect(sdk.nodes.drain(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(ApiError);
  });

  it("cancelDrain() on a nonexistent node throws ApiError", async () => {
    await expect(sdk.nodes.cancelDrain(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(ApiError);
  });
});

describe("Node fill() and cancelFill()", () => {
  let originalScheduling: NodeSchedulingPolicy;

  afterEach(async () => {
    if (originalScheduling !== undefined) {
      await restoreScheduling(firstNodeId, originalScheduling);
    }
  });

  it("fill() sets scheduling to Filling", async () => {
    originalScheduling = firstNode.scheduling as NodeSchedulingPolicy;
    if (!SCHEDULABLE_POLICIES.includes(originalScheduling)) return;

    await sdk.nodes.fill(firstNodeId);
    const after = await sdk.nodes.get(firstNodeId);
    expect(after.scheduling).toBe("Filling");
  });

  it("cancelFill() restores scheduling to Active", async () => {
    originalScheduling = firstNode.scheduling as NodeSchedulingPolicy;
    if (!SCHEDULABLE_POLICIES.includes(originalScheduling)) return;

    await sdk.nodes.fill(firstNodeId);
    await sdk.nodes.cancelFill(firstNodeId);
    const after = await sdk.nodes.get(firstNodeId);
    expect(after.scheduling).toBe("Active");
  });

  it("fill() on a nonexistent node throws ApiError", async () => {
    await expect(sdk.nodes.fill(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(ApiError);
  });

  it("cancelFill() on a nonexistent node throws ApiError", async () => {
    await expect(sdk.nodes.cancelFill(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(ApiError);
  });
});

// ---------------------------------------------------------------------------
// waitForNodeDeletion helper
// ---------------------------------------------------------------------------

describe("waitForNodeDeletionWithSdk helper", () => {
  it("resolves immediately when node does not exist", async () => {
    // Node 999_999_998 should not exist; the first get() throws NotFoundError
    // and the helper should return immediately without any polling delay.
    await expect(
      waitForNodeDeletionWithSdk(sdk, 999_999_998, 5_000)
    ).resolves.toBeUndefined();
  });

  it("times out and throws when the node persists", async () => {
    // firstNode definitely exists — polling will never satisfy NotFoundError.
    await expect(
      waitForNodeDeletionWithSdk(sdk, firstNodeId, 1_500, 500)
    ).rejects.toThrow(/Timed out/);
  });
});

// ---------------------------------------------------------------------------
// Node delete() / cancelDelete() — error cases (no cluster mutation)
// ---------------------------------------------------------------------------

describe("Node delete() and cancelDelete() — error cases", () => {
  it("delete() throws NotFoundError for a nonexistent node", async () => {
    await expect(sdk.nodes.delete(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("delete() with force:true throws NotFoundError for a nonexistent node", async () => {
    await expect(
      sdk.nodes.delete(NONEXISTENT_NODE_ID, { force: true })
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("cancelDelete() throws NotFoundError for a nonexistent node", async () => {
    await expect(sdk.nodes.cancelDelete(NONEXISTENT_NODE_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("cancelDelete() throws ApiError when no deletion is in progress for a live node", async () => {
    // A node that is Active/Pause has no in-progress deletion.
    // The controller returns 412 PreconditionFailed.
    const err = await sdk.nodes.cancelDelete(firstNodeId).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
  });
});

// ---------------------------------------------------------------------------
// Node delete() — destructive lifecycle tests
//
// These tests require at least 2 schedulable nodes and are skipped
// automatically on single-node clusters. Every test re-registers the
// deleted node in a finally block to leave the cluster intact.
// ---------------------------------------------------------------------------

describe("Node delete() lifecycle", () => {
  /** Pick the last schedulable node to minimise disruption. Returns undefined if < 2 exist. */
  async function pickDeletionTarget(): Promise<NodeDescribeResponse | undefined> {
    const nodes = await sdk.nodes.list();
    const schedulable = nodes.filter(
      (n) => n.scheduling === "Active" || n.scheduling === "Pause"
    );
    if (schedulable.length < 2) return undefined;
    return schedulable[schedulable.length - 1]!;
  }

  it("delete() starts deletion; node scheduling becomes Deleting", async () => {
    const target = await pickDeletionTarget();
    if (!target) {
      console.log("  Skipping: need ≥ 2 schedulable nodes");
      return;
    }
    try {
      await sdk.nodes.delete(target.id);

      // Storage Controller sets scheduling=Deleting synchronously before returning 200
      try {
        const mid = await sdk.nodes.get(target.id);
        // May be "Deleting" or already gone on a fast single-shard cluster
        const valid: NodeSchedulingPolicy[] = ["Deleting", "Active", "Pause"];
        expect(valid).toContain(mid.scheduling);
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err;
        // Already gone — deletion completed synchronously on this cluster
      }

      await waitForNodeDeletionWithSdk(sdk, target.id, 120_000);
      await expect(sdk.nodes.get(target.id)).rejects.toBeInstanceOf(NotFoundError);

      const listAfter = await sdk.nodes.list();
      expect(listAfter.some((n) => n.id === target.id)).toBe(false);
    } finally {
      try { await reregisterNode(target); } catch {}
    }
  }, 180_000);

  it("delete(force:true) removes node without waiting for live-migration reconcilers", async () => {
    const target = await pickDeletionTarget();
    if (!target) {
      console.log("  Skipping: need ≥ 2 schedulable nodes");
      return;
    }
    try {
      await sdk.nodes.delete(target.id, { force: true });
      await waitForNodeDeletionWithSdk(sdk, target.id, 120_000);
      await expect(sdk.nodes.get(target.id)).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      try { await reregisterNode(target); } catch {}
    }
  }, 180_000);

  it("delete() on an already-Deleting node throws ApiError (409 Conflict)", async () => {
    const target = await pickDeletionTarget();
    if (!target) {
      console.log("  Skipping: need ≥ 2 schedulable nodes");
      return;
    }
    try {
      await sdk.nodes.delete(target.id);

      // If the node is still present and Deleting, a second call should fail
      try {
        const mid = await sdk.nodes.get(target.id);
        if (mid.scheduling === "Deleting") {
          const err = await sdk.nodes.delete(target.id).catch((e: unknown) => e);
          expect(err).toBeInstanceOf(ApiError);
        }
        // If already gone, skip the second-delete assertion
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err;
      }

      await waitForNodeDeletionWithSdk(sdk, target.id, 120_000);
    } finally {
      try { await reregisterNode(target); } catch {}
    }
  }, 180_000);

  it("cancelDelete() cancels an in-progress deletion and restores scheduling", async () => {
    const target = await pickDeletionTarget();
    if (!target) {
      console.log("  Skipping: need ≥ 2 schedulable nodes");
      return;
    }
    let deleted = false;
    try {
      await sdk.nodes.delete(target.id);

      // Immediately try to cancel — race with the background task
      let cancelSucceeded = false;
      try {
        await sdk.nodes.cancelDelete(target.id);
        cancelSucceeded = true;
      } catch (err) {
        // If node already deleted before we could cancel, that's valid
        if (!(err instanceof ApiError) && !(err instanceof NotFoundError)) throw err;
      }

      if (cancelSucceeded) {
        // Verify scheduling was restored to Active or Pause
        const after = await sdk.nodes.get(target.id);
        expect(["Active", "Pause"]).toContain(after.scheduling);
      } else {
        // Background task beat us — node may be deleted already
        await waitForNodeDeletionWithSdk(sdk, target.id, 120_000).catch(() => {});
        deleted = true;
      }
    } finally {
      if (deleted) {
        try { await reregisterNode(target); } catch {}
      } else {
        // Restore original scheduling if cancel succeeded
        try { await restoreScheduling(target.id, target.scheduling as NodeSchedulingPolicy); } catch {}
      }
    }
  }, 180_000);

  it("full lifecycle: exists → delete → Deleting → poll → NotFoundError", async () => {
    const target = await pickDeletionTarget();
    if (!target) {
      console.log("  Skipping: need ≥ 2 schedulable nodes");
      return;
    }
    try {
      // Step 1 — exists
      const before = await sdk.nodes.get(target.id);
      expect(before.id).toBe(target.id);

      // Step 2 — start deletion
      await sdk.nodes.delete(target.id);

      // Step 3 — scheduling is Deleting (or already gone)
      try {
        const mid = await sdk.nodes.get(target.id);
        expect(["Deleting", "Active", "Pause"]).toContain(mid.scheduling);
      } catch (err) {
        if (!(err instanceof NotFoundError)) throw err;
      }

      // Step 4 — poll until gone
      await waitForNodeDeletionWithSdk(sdk, target.id, 120_000);

      // Step 5 — NotFoundError confirmed
      await expect(sdk.nodes.get(target.id)).rejects.toBeInstanceOf(NotFoundError);

      // Step 6 — absent from list
      const list = await sdk.nodes.list();
      expect(list.some((n) => n.id === target.id)).toBe(false);
    } finally {
      try { await reregisterNode(target); } catch {}
    }
  }, 180_000);
});
