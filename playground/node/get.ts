/**
 * Get a single pageserver node — status from the Storage Controller.
 *
 * Endpoint: GET /control/v1/node/:node_id  (Storage Controller administrative surface)
 * Returns:  NodeDescribeResponse
 *
 * Discovery priority:
 *   1. NEON_NODE_ID environment variable (explicit)
 *   2. Auto-discover the first node returned by GET /control/v1/node
 *
 * Run: npx tsx playground/node/get.ts
 * Run: NEON_NODE_ID=<id> npx tsx playground/node/get.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";

async function main() {
  console.log("=== Node Get ===\n");

  const sdk = getSdk();
  const envNodeId = process.env["NEON_NODE_ID"];

  let nodeId: number;

  if (envNodeId !== undefined) {
    const parsed = Number(envNodeId);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(
        `NEON_NODE_ID must be a non-negative integer, got: "${envNodeId}"`
      );
    }
    console.log(`Using node from NEON_NODE_ID: ${parsed}\n`);
    nodeId = parsed;
  } else {
    // Auto-discover the first node
    const nodes = await sdk.nodes.list();
    const first = nodes[0];
    if (first === undefined) {
      throw new Error(
        "No nodes found on this cluster. " +
          "Ensure at least one pageserver is registered with the Storage Controller."
      );
    }
    console.log(`Auto-discovered node: ${first.id}\n`);
    nodeId = first.id;
  }

  const node = await sdk.nodes.get(nodeId);

  console.log(`Node ID      : ${node.id}`);
  console.log(`Availability : ${node.availability}`);
  console.log(`Scheduling   : ${node.scheduling}`);
  console.log(`HTTP address : ${node.listen_http_addr}:${node.listen_http_port}`);
  console.log(`PG address   : ${node.listen_pg_addr}:${node.listen_pg_port}`);
  console.log(`gRPC address : ${node.listen_grpc_addr}:${node.listen_grpc_port}`);
  console.log(`AZ           : ${node.availability_zone_id || "(not set)"}`);

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
