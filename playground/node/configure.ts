/**
 * Configure the availability state and/or scheduling policy of a pageserver node.
 *
 * Endpoint: PUT /control/v1/node/:node_id/config  (Storage Controller, Admin scope)
 * Request:  NodeConfigureRequest
 * Response: 200 OK, empty body
 *
 * Both `availability` and `scheduling` are optional — only the fields you
 * supply are changed. Omitting a field leaves the current value untouched.
 *
 * Required environment variables:
 *   NEON_NODE_ID     — numeric node ID to configure
 *
 * Optional environment variables (at least one must be set):
 *   NEON_AVAILABILITY  — new availability:  Active | WarmingUp | Offline
 *   NEON_SCHEDULING    — new scheduling:    Active | Filling | Pause | Draining
 *
 * Discovery: if NEON_NODE_ID is not set, the first node returned by
 * GET /control/v1/node is used automatically.
 *
 * Run: NEON_NODE_ID=1 NEON_SCHEDULING=Pause \
 *        npx tsx playground/node/configure.ts
 *
 * Run: NEON_NODE_ID=1 NEON_AVAILABILITY=Offline NEON_SCHEDULING=Pause \
 *        npx tsx playground/node/configure.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import type {
  NodeAvailabilityWrapper,
  NodeSchedulingPolicy,
  NodeConfigureRequest,
} from "../../src/index.js";

const VALID_AVAILABILITY: readonly NodeAvailabilityWrapper[] = ["Active", "WarmingUp", "Offline"];
const VALID_SCHEDULING: readonly NodeSchedulingPolicy[] = ["Active", "Filling", "Pause", "Draining"];

async function main() {
  console.log("=== Node Configure ===\n");

  const sdk = getSdk();
  const envNodeId  = process.env["NEON_NODE_ID"];
  const envAvail   = process.env["NEON_AVAILABILITY"];
  const envSched   = process.env["NEON_SCHEDULING"];

  // ── Resolve node ID ───────────────────────────────────────────────────────
  let nodeId: number;
  if (envNodeId !== undefined && envNodeId.trim() !== "") {
    const parsed = Number(envNodeId.trim());
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(`NEON_NODE_ID must be a non-negative integer, got: "${envNodeId}"`);
    }
    console.log(`Using node from NEON_NODE_ID: ${parsed}`);
    nodeId = parsed;
  } else {
    const nodes = await sdk.nodes.list();
    const first = nodes[0];
    if (first === undefined) {
      throw new Error(
        "No nodes found on this cluster. " +
          "Set NEON_NODE_ID or ensure at least one node is registered."
      );
    }
    console.log(`Auto-discovered node: ${first.id}`);
    nodeId = first.id;
  }

  // ── Validate and parse optional fields ───────────────────────────────────
  let availability: NodeAvailabilityWrapper | undefined;
  if (envAvail !== undefined && envAvail.trim() !== "") {
    const v = envAvail.trim() as NodeAvailabilityWrapper;
    if (!(VALID_AVAILABILITY as readonly string[]).includes(v)) {
      throw new Error(
        `NEON_AVAILABILITY must be one of: ${VALID_AVAILABILITY.join(", ")}. Got: "${envAvail}"`
      );
    }
    availability = v;
  }

  let scheduling: NodeSchedulingPolicy | undefined;
  if (envSched !== undefined && envSched.trim() !== "") {
    const v = envSched.trim() as NodeSchedulingPolicy;
    if (!(VALID_SCHEDULING as readonly string[]).includes(v)) {
      throw new Error(
        `NEON_SCHEDULING must be one of: ${VALID_SCHEDULING.join(", ")}. Got: "${envSched}"`
      );
    }
    scheduling = v;
  }

  if (availability === undefined && scheduling === undefined) {
    throw new Error(
      "Nothing to configure. " +
        "Set at least one of NEON_AVAILABILITY or NEON_SCHEDULING.\n" +
        `  NEON_AVAILABILITY: ${VALID_AVAILABILITY.join(" | ")}\n` +
        `  NEON_SCHEDULING:   ${VALID_SCHEDULING.join(" | ")}`
    );
  }

  const request: NodeConfigureRequest = {
    node_id: nodeId,
    ...(availability !== undefined ? { availability } : {}),
    ...(scheduling   !== undefined ? { scheduling   } : {}),
  };

  console.log("\nApplying configuration:");
  console.log(`  node_id      : ${nodeId}`);
  if (availability !== undefined) console.log(`  availability : ${availability}`);
  if (scheduling   !== undefined) console.log(`  scheduling   : ${scheduling}`);
  console.log();

  await sdk.nodes.configure(nodeId, request);

  // Confirm by re-fetching the node
  const node = await sdk.nodes.get(nodeId);
  console.log("Node after configuration:");
  console.log(`  node_id      : ${node.id}`);
  console.log(`  availability : ${node.availability}`);
  console.log(`  scheduling   : ${node.scheduling}`);
  console.log(`  HTTP address : ${node.listen_http_addr}:${node.listen_http_port}`);
  console.log(`  PG address   : ${node.listen_pg_addr}:${node.listen_pg_port}`);
  console.log(`  gRPC address : ${node.listen_grpc_addr}:${node.listen_grpc_port}`);
  console.log(`  AZ           : ${node.availability_zone_id || "(not set)"}`);

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
