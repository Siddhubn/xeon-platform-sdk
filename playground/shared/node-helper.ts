/**
 * Shared playground helpers for node operations.
 *
 * These helpers are for playground scripts and integration tests ONLY.
 * The SDK itself (NodeService, StorageControllerClient) never polls —
 * deletion is intentionally asynchronous at the SDK layer.
 */

import { NeonSDK, NotFoundError } from "../../src/index.js";
import type { NodeId } from "../../src/index.js";
import { getSdk } from "./sdk.js";

// ---------------------------------------------------------------------------
// Node ID resolution
// ---------------------------------------------------------------------------

/**
 * Resolves a node ID from NEON_NODE_ID env var or auto-discovers the first
 * node. Shared by all node playground scripts.
 */
export async function resolveNodeId(envNodeId?: string): Promise<number> {
  const raw = envNodeId ?? process.env["NEON_NODE_ID"];

  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw.trim());
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(`NEON_NODE_ID must be a non-negative integer, got: "${raw}"`);
    }
    console.log(`Using node from NEON_NODE_ID: ${parsed}`);
    return parsed;
  }

  const sdk = getSdk();
  const nodes = await sdk.nodes.list();
  const first = nodes[0];
  if (first === undefined) {
    throw new Error(
      "No nodes found on this cluster. " +
        "Set NEON_NODE_ID or ensure at least one node is registered."
    );
  }
  console.log(`Auto-discovered node: ${first.id}`);
  return first.id;
}

// ---------------------------------------------------------------------------
// Deletion completion polling
// ---------------------------------------------------------------------------

/**
 * Polls sdk.nodes.get(nodeId) every second until the node is gone (NotFoundError).
 *
 * This helper exists ONLY for playground scripts and integration tests.
 * The SDK itself returns immediately from delete() — it does not poll.
 *
 * @param nodeId    - The node to wait for.
 * @param timeoutMs - Maximum wait time in milliseconds (default: 60 000).
 * @param intervalMs- Poll interval in milliseconds (default: 1 000).
 *
 * @throws Error with message "Timed out" if the node is still present after
 *   timeoutMs milliseconds.
 */
export async function waitForNodeDeletion(
  nodeId: NodeId,
  timeoutMs = 60_000,
  intervalMs = 1_000
): Promise<void> {
  const sdk = getSdk();
  const deadline = Date.now() + timeoutMs;

  while (true) {
    try {
      await sdk.nodes.get(nodeId);
    } catch (err) {
      if (err instanceof NotFoundError) {
        // Node is gone — deletion confirmed
        return;
      }
      throw err;
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for node ${nodeId} to be deleted after ${timeoutMs}ms.`
      );
    }

    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
  }
}

// ---------------------------------------------------------------------------
// Test helpers (re-exported for integration tests)
// ---------------------------------------------------------------------------

/**
 * waitForNodeDeletion variant that accepts an explicit sdk instance.
 * Used by integration tests which construct their own NeonSDK().
 */
export async function waitForNodeDeletionWithSdk(
  sdk: NeonSDK,
  nodeId: NodeId,
  timeoutMs = 60_000,
  intervalMs = 1_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    try {
      await sdk.nodes.get(nodeId);
    } catch (err) {
      if (err instanceof NotFoundError) {
        return;
      }
      throw err;
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for node ${nodeId} to be deleted after ${timeoutMs}ms.`
      );
    }

    await new Promise<void>((resolve) => setTimeout(resolve, intervalMs));
  }
}
