/// <reference types="node" />
/**
 * Timeline lifecycle integration test.
 *
 * Exercises the full create → list → get → delete sequence on a temporary
 * timeline. Verifies that the timeline is unreachable after deletion.
 * Never mutates existing cluster data beyond the temporary timeline.
 *
 * Discovery priority for tenant:
 *   1. NEON_TENANT_ID environment variable
 *   2. Auto-discover the first tenant on the cluster
 *
 * Run: npx tsx playground/timeline/lifecycle.ts
 * Run: NEON_TENANT_ID=<id> npx tsx playground/timeline/lifecycle.ts
 */
import { NotFoundError } from "../../src/index.js";
import { getSdk } from "../shared/sdk.js";
import { getFirstTenant, getTenantOrFail } from "../shared/tenant-helper.js";
import {
  createTemporaryTimeline,
  cleanupTemporaryTimeline,
} from "../shared/timeline-helper.js";

function pass(step: string, detail = ""): void {
  const suffix = detail ? `  (${detail})` : "";
  console.log(`  ✓ PASS  ${step}${suffix}`);
}

async function main() {
  console.log("=== Timeline Lifecycle ===\n");

  const sdk = getSdk();

  // Resolve tenant
  let tenantId: string;
  const envTenantId = process.env["NEON_TENANT_ID"];
  if (envTenantId) {
    console.log(`Using tenant from NEON_TENANT_ID: ${envTenantId}\n`);
    await getTenantOrFail(envTenantId);
    tenantId = envTenantId;
  } else {
    const tenant = await getFirstTenant();
    console.log(`Auto-discovered tenant: ${tenant.tenant_id}\n`);
    tenantId = tenant.tenant_id;
  }

  let timelineId = "";

  try {
    // Step 1: Create
    process.stdout.write("  → createTemporaryTimeline()  ");
    const { timelineId: id, response } = await createTemporaryTimeline(tenantId);
    timelineId = id;
    pass(
      `created ${timelineId}`,
      `state=${typeof response.state === "string" ? response.state : "Broken"}, pg_version=${response.pg_version}`
    );

    // Step 2: List — confirm it appears
    process.stdout.write("  → sdk.timelines.list()       ");
    const timelines = await sdk.timelines.list(tenantId);
    const found = timelines.some((t) => t.timeline_id === timelineId);
    if (!found) {
      throw new Error(`Created timeline ${timelineId} not found in list response`);
    }
    pass("timeline appears in list", `${timelines.length} total`);

    // Step 3: Get (cross-shard describe)
    process.stdout.write("  → sdk.timelines.get()        ");
    const detail = await sdk.timelines.get(tenantId, timelineId);
    pass(
      "cross-shard describe succeeded",
      `${detail.shards.length} shard(s)`
    );

    // Step 4: Delete
    process.stdout.write("  → sdk.timelines.delete()     ");
    await sdk.timelines.delete(tenantId, timelineId);
    pass(`deleted ${timelineId}`);

    // Step 5: Verify NotFoundError (via list — the timeline should be gone)
    process.stdout.write("  → verify deletion            ");
    const timelineListAfter = await sdk.timelines.list(tenantId);
    const stillPresent = timelineListAfter.some((t) => t.timeline_id === timelineId);
    if (stillPresent) {
      throw new Error(`Timeline ${timelineId} still appears in list after deletion`);
    }
    pass("timeline absent from list after deletion");

    console.log("\n=== Timeline lifecycle test PASSED ===");
  } finally {
    // Cleanup: safe even if step 4 already deleted it
    if (timelineId) {
      await cleanupTemporaryTimeline(tenantId, timelineId);
    }
  }
}

main().catch((err: unknown) => {
  console.error("\n✗ FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
