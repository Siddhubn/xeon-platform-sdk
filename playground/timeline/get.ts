/**
 * Get a timeline — cross-shard description from the Storage Controller.
 *
 * Endpoint: GET /control/v1/tenant/:tenant_id/timeline/:timeline_id
 * Returns:  TenantTimelineDescribeResponse
 *
 * Discovery priority:
 *   1. NEON_TENANT_ID + NEON_TIMELINE_ID environment variables (explicit — use for debugging)
 *   2. Auto-discover the first tenant with timelines, then its first timeline
 *
 * Run: npx tsx playground/timeline/get.ts
 * Run: NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> npx tsx playground/timeline/get.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import {
  getFirstTenantWithTimelines,
  getTenantOrFail,
} from "../shared/tenant-helper.js";
import { getFirstTimeline } from "../shared/timeline-helper.js";

async function main() {
  console.log("=== Timeline Get ===\n");

  const sdk = getSdk();

  const envTenantId = process.env["NEON_TENANT_ID"];
  const envTimelineId = process.env["NEON_TIMELINE_ID"];

  let tenantId: string;
  let timelineId: string;

  if (envTenantId && envTimelineId) {
    console.log(`Using tenant   from NEON_TENANT_ID  : ${envTenantId}`);
    console.log(`Using timeline from NEON_TIMELINE_ID: ${envTimelineId}\n`);
    await getTenantOrFail(envTenantId);
    tenantId = envTenantId;
    timelineId = envTimelineId;
  } else if (envTenantId) {
    console.log(`Using tenant from NEON_TENANT_ID: ${envTenantId}`);
    await getTenantOrFail(envTenantId);
    tenantId = envTenantId;
    const first = await getFirstTimeline(tenantId);
    console.log(`Auto-discovered timeline: ${first.timeline_id}\n`);
    timelineId = first.timeline_id;
  } else {
    const { tenant } = await getFirstTenantWithTimelines();
    console.log(`Auto-discovered tenant  : ${tenant.tenant_id}`);
    tenantId = tenant.tenant_id;
    const first = await getFirstTimeline(tenantId);
    console.log(`Auto-discovered timeline: ${first.timeline_id}\n`);
    timelineId = first.timeline_id;
  }

  const result = await sdk.timelines.get(tenantId, timelineId);

  console.log(`Tenant   : ${tenantId}`);
  console.log(`Timeline : ${timelineId}`);
  console.log(`Shards   : ${result.shards.length}\n`);

  console.table(
    result.shards.map((s) => ({
      shard: s.tenant_id,
      state: typeof s.state === "string" ? s.state : "Broken",
      last_record_lsn: s.last_record_lsn,
      remote_consistent_lsn: s.remote_consistent_lsn,
      pg_version: s.pg_version,
    }))
  );

  if (result.image_consistent_lsn !== undefined) {
    console.log(`\nimage_consistent_lsn: ${result.image_consistent_lsn}`);
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
