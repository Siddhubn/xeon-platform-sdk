/// <reference types="node" />
/**
 * Delete a timeline. IRREVERSIBLE — all data on this timeline is permanently removed.
 *
 * Endpoint: DELETE /v1/tenant/:tenant_id/timeline/:timeline_id
 *
 * Both NEON_TENANT_ID and NEON_TIMELINE_ID must be set.
 *
 * Run: NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> npx tsx playground/timeline/delete.ts
 */
import { cleanupTemporaryTimeline } from "../shared/timeline-helper.js";
import { getTenantOrFail } from "../shared/tenant-helper.js";

async function main() {
  console.log("=== Timeline Delete ===\n");

  const tenantId = process.env["NEON_TENANT_ID"];
  const timelineId = process.env["NEON_TIMELINE_ID"];

  if (!tenantId || !timelineId) {
    throw new Error(
      "Both NEON_TENANT_ID and NEON_TIMELINE_ID must be set.\n" +
        "Example:\n" +
        "  NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> npx tsx playground/timeline/delete.ts"
    );
  }

  await getTenantOrFail(tenantId); // validate tenant exists first

  console.log(`Tenant ID  : ${tenantId}`);
  console.log(`Timeline ID: ${timelineId}`);

  await cleanupTemporaryTimeline(tenantId, timelineId);

  console.log("\n✓ Success. Timeline deleted.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
