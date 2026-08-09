/**
 * List all pageserver nodes registered with the Storage Controller.
 *
 * Endpoint: GET /control/v1/node  (Storage Controller administrative surface)
 * Returns:  NodeDescribeResponse[]
 *
 * All nodes are returned regardless of availability state (Active, Offline,
 * Decomissioned). The table shows each node's ID, availability, scheduling
 * policy, and listen addresses (HTTP, PG, gRPC).
 *
 * Run: npx tsx playground/node/list.ts
 */
import { getSdk } from "../shared/sdk.js";

async function main() {
  console.log("=== Node List ===\n");

  const sdk = getSdk();
  const nodes = await sdk.nodes.list();

  console.log(`Found ${nodes.length} node(s):\n`);

  if (nodes.length === 0) {
    console.log("No nodes registered on this cluster.");
    return;
  }

  console.table(
    nodes.map((n) => ({
      id:           n.id,
      availability: n.availability,
      scheduling:   n.scheduling,
      http:         `${n.listen_http_addr}:${n.listen_http_port}`,
      pg:           `${n.listen_pg_addr}:${n.listen_pg_port}`,
      grpc:         `${n.listen_grpc_addr}:${n.listen_grpc_port}`,
      az:           n.availability_zone_id || "—",
    }))
  );

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
