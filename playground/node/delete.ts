/**
 * Start the asynchronous deletion of a pageserver node.
 *
 * Endpoint: PUT /control/v1/node/:node_id/delete[?force=true]
 *           (Storage Controller, Admin scope)
 *
 * Deletion is ASYNCHRONOUS. The Storage Controller:
 *   1. Sets the node's scheduling to "Deleting"
 *   2. Migrates all shard primaries to other nodes in a background task
 *   3. Writes a tombstone to the database
 *   4. Removes the node from the registry
 *
 * This script starts the deletion and then waits using waitForNodeDeletion()
 * until the node disappears (GET returns NotFoundError).
 *
 * Discovery priority:
 *   1. NEON_NODE_ID  environment variable (explicit)
 *   2. Auto-discover the first node returned by GET /control/v1/node
 *
 * Optional:
 *   NEON_FORCE_DELETE=true  — pass force=true to skip waiting for observed
 *                             locations (use when node is unreachable)
 *
 * Run: NEON_NODE_ID=<id> npx tsx playground/node/delete.ts
 * Run: NEON_NODE_ID=<id> NEON_FORCE_DELETE=true npx tsx playground/node/delete.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { resolveNodeId, waitForNodeDeletion } from "../shared/node-helper.js";

async function main() {
  console.log("=== Node Delete ===\n");

  const sdk = getSdk();
  const nodeId = await resolveNodeId();

  // ── Parse force flag ──────────────────────────────────────────────────────
  const forceRaw = process.env["NEON_FORCE_DELETE"];
  const force = forceRaw?.trim().toLowerCase() === "true";

  // ── Show current state before deletion ───────────────────────────────────
  const node = await sdk.nodes.get(nodeId);
  console.log("\nCurrent node state:");
  console.log(`  node_id      : ${node.id}`);
  console.log(`  scheduling   : ${node.scheduling}`);
  console.log(`  availability : ${node.availability}`);
  if (force) {
    console.log("\n⚠  force=true — skipping wait for observed locations");
  }
  console.log();

  // ── Start deletion ────────────────────────────────────────────────────────
  await sdk.nodes.delete(nodeId, { force });
  console.log(`Delete operation accepted for node ${nodeId}.`);
  console.log("Background task is now running on the Storage Controller.");
  console.log("Waiting for deletion to complete...\n");

  // ── Wait until node is gone ───────────────────────────────────────────────
  await waitForNodeDeletion(nodeId);

  console.log(`✓ Node ${nodeId} deleted.`);
  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
