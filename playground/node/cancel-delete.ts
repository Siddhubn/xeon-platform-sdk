/**
 * Cancel an in-progress asynchronous node deletion.
 *
 * Endpoint: DELETE /control/v1/node/:node_id/delete
 *           (Storage Controller, Infra scope)
 *
 * Signals the background deletion task to stop. The Storage Controller
 * restores the node's scheduling policy to whatever it was before the
 * deletion started (Active or Pause).
 *
 * Fails with ApiError (412 PreconditionFailed) if no deletion is currently
 * in progress for the given node.
 *
 * Discovery priority:
 *   1. NEON_NODE_ID  environment variable (explicit)
 *   2. Auto-discover the first node returned by GET /control/v1/node
 *
 * Run: NEON_NODE_ID=<id> npx tsx playground/node/cancel-delete.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { resolveNodeId } from "../shared/node-helper.js";

async function main() {
  console.log("=== Node Cancel Delete ===\n");

  const sdk = getSdk();
  const nodeId = await resolveNodeId();

  // ── Show current state before cancellation ────────────────────────────────
  const before = await sdk.nodes.get(nodeId);
  console.log("\nNode state before cancel:");
  console.log(`  node_id      : ${before.id}`);
  console.log(`  scheduling   : ${before.scheduling}`);
  console.log(`  availability : ${before.availability}`);
  console.log();

  // ── Cancel deletion ───────────────────────────────────────────────────────
  await sdk.nodes.cancelDelete(nodeId);
  console.log("Delete cancelled.");

  // ── Show state after cancellation ────────────────────────────────────────
  const after = await sdk.nodes.get(nodeId);
  console.log("\nNode state after cancel:");
  console.log(`  node_id      : ${after.id}`);
  console.log(`  scheduling   : ${after.scheduling}`);
  console.log(`  availability : ${after.availability}`);
  console.log();

  // ── Verify scheduling was restored ───────────────────────────────────────
  if (after.scheduling !== "Active" && after.scheduling !== "Pause") {
    throw new Error(
      `Expected scheduling "Active" or "Pause" after cancelDelete, got: "${after.scheduling}"`
    );
  }

  console.log(`✓ Node ${nodeId} scheduling restored to ${after.scheduling}.`);
  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
