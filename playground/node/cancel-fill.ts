/**
 * Cancel an in-progress fill on a pageserver node.
 *
 * Sets the node's scheduling policy back to "Active", stopping the active
 * shard migration onto this node. Use this to abort a fill that was started
 * with sdk.nodes.fill() or playground/node/fill.ts.
 *
 * This is a convenience wrapper around sdk.nodes.configure().
 * No new HTTP endpoint is used — the call goes through:
 *   PUT /control/v1/node/:node_id/config  { scheduling: "Active" }
 *
 * Discovery priority:
 *   1. NEON_NODE_ID environment variable (explicit)
 *   2. Auto-discover the first node returned by GET /control/v1/node
 *
 * Run: npx tsx playground/node/cancel-fill.ts
 * Run: NEON_NODE_ID=<id> npx tsx playground/node/cancel-fill.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";

async function resolveNodeId(): Promise<number> {
  const sdk = getSdk();
  const envNodeId = process.env["NEON_NODE_ID"];

  if (envNodeId !== undefined && envNodeId.trim() !== "") {
    const parsed = Number(envNodeId.trim());
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(`NEON_NODE_ID must be a non-negative integer, got: "${envNodeId}"`);
    }
    console.log(`Using node from NEON_NODE_ID: ${parsed}`);
    return parsed;
  }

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

function printNode(label: string, scheduling: string, availability: string): void {
  console.log(`${label}`);
  console.log(`  scheduling   : ${scheduling}`);
  console.log(`  availability : ${availability}`);
}

async function main() {
  console.log("=== Node Cancel Fill ===\n");

  const sdk = getSdk();
  const nodeId = await resolveNodeId();

  // State before
  const before = await sdk.nodes.get(nodeId);
  printNode("Before:", before.scheduling, before.availability);
  console.log();

  // Cancel fill
  await sdk.nodes.cancelFill(nodeId);

  // State after
  const after = await sdk.nodes.get(nodeId);
  printNode("After:", after.scheduling, after.availability);
  console.log();

  // Verify
  if (after.scheduling !== "Active") {
    throw new Error(
      `Expected scheduling "Active" after cancelFill, got: "${after.scheduling}"`
    );
  }

  console.log(`✓ Node ${nodeId} scheduling restored to Active.`);
  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
