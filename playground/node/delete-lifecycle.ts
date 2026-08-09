/**
 * Node deletion lifecycle demonstration.
 *
 * This script demonstrates the complete asynchronous deletion workflow:
 *
 *   1. Verify the node exists (GET /control/v1/node/:id)
 *   2. Start deletion     (PUT /control/v1/node/:id/delete)
 *   3. Immediately verify the delete was accepted (scheduling = "Deleting")
 *   4. Poll until the node disappears (NotFoundError)
 *   5. Confirm the node is truly gone
 *
 * This script NEVER uses the deprecated DELETE /control/v1/node/:id endpoint.
 *
 * Discovery priority:
 *   1. NEON_NODE_ID  environment variable (explicit)
 *   2. Auto-discover the first node returned by GET /control/v1/node
 *
 * Optional:
 *   NEON_FORCE_DELETE=true  — pass force=true to skip waiting for observed
 *                             locations (use when node is unreachable)
 *
 * Run: NEON_NODE_ID=<id> npx tsx playground/node/delete-lifecycle.ts
 * Run: NEON_NODE_ID=<id> NEON_FORCE_DELETE=true npx tsx playground/node/delete-lifecycle.ts
 */
/// <reference types="node" />
import { NotFoundError } from "../../src/index.js";
import { getSdk } from "../shared/sdk.js";
import { resolveNodeId, waitForNodeDeletion } from "../shared/node-helper.js";

function pass(step: string, detail = ""): void {
  const suffix = detail ? `  (${detail})` : "";
  console.log(`  ✓ PASS  ${step}${suffix}`);
}

async function main() {
  console.log("=== Node Deletion Lifecycle ===\n");

  const sdk = getSdk();
  const nodeId = await resolveNodeId();

  const forceRaw = process.env["NEON_FORCE_DELETE"];
  const force = forceRaw?.trim().toLowerCase() === "true";
  if (force) {
    console.log("⚠  force=true — observed locations will not be awaited\n");
  }

  // ── Step 1: Verify node exists ────────────────────────────────────────────
  process.stdout.write("  → sdk.nodes.get()               ");
  const node = await sdk.nodes.get(nodeId);
  pass(
    `node ${nodeId} exists`,
    `scheduling=${node.scheduling}, availability=${node.availability}`
  );

  // ── Step 2: Start deletion ────────────────────────────────────────────────
  process.stdout.write("  → sdk.nodes.delete()            ");
  await sdk.nodes.delete(nodeId, { force });
  pass("delete accepted — background task running");

  // ── Step 3: Immediately verify scheduling is "Deleting" ──────────────────
  // The Storage Controller sets scheduling="Deleting" synchronously before
  // returning 200, so a GET immediately after should reflect this state.
  process.stdout.write("  → sdk.nodes.get() (verify)      ");
  let deletingConfirmed = false;
  try {
    const mid = await sdk.nodes.get(nodeId);
    if (mid.scheduling === "Deleting") {
      deletingConfirmed = true;
      pass("scheduling = Deleting confirmed");
    } else {
      // Node may have already been deleted if the cluster is very fast
      pass(
        `scheduling = ${mid.scheduling} (node may finish quickly on small clusters)`
      );
    }
  } catch (err) {
    if (err instanceof NotFoundError) {
      // Extremely fast deletion — valid outcome
      deletingConfirmed = false;
      pass("node already gone before second GET (very fast deletion)");
    } else {
      throw err;
    }
  }

  // ── Step 4: Poll until gone ───────────────────────────────────────────────
  if (deletingConfirmed) {
    process.stdout.write("  → waitForNodeDeletion()         ");
    await waitForNodeDeletion(nodeId, 120_000);
    pass("node disappeared — deletion complete");
  }

  // ── Step 5: Confirm node is truly gone ───────────────────────────────────
  process.stdout.write("  → sdk.nodes.get() (final)       ");
  let notFoundConfirmed = false;
  try {
    await sdk.nodes.get(nodeId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFoundConfirmed = true;
      pass("NotFoundError confirmed — node removed from registry");
    } else {
      throw err;
    }
  }

  if (!notFoundConfirmed) {
    throw new Error(
      `Node ${nodeId} still exists after deletion workflow — unexpected.`
    );
  }

  console.log("\n=== Node deletion lifecycle PASSED ===");
}

main().catch((err: unknown) => {
  console.error("\n✗ FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
