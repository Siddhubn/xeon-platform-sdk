/**
 * List all timelines for a tenant.
 *
 * Endpoint: GET /v1/tenant/:tenant_id/timeline  (pageserver passthrough)
 * Returns:  TimelineInfo[]
 *
 * Discovery priority:
 *   1. NEON_TENANT_ID environment variable (explicit — use for debugging)
 *   2. Auto-discover the first tenant that owns at least one timeline
 *
 * Run: npx tsx playground/timeline/list.ts
 * Run: NEON_TENANT_ID=<id> npx tsx playground/timeline/list.ts
 */
import { getSdk } from "../shared/sdk.js";
import {
  getFirstTenantWithTimelines,
  getTenantOrFail,
} from "../shared/tenant-helper.js";

async function main() {
  console.log("=== Timeline List ===\n");

  const sdk = getSdk();

  let tenantId: string;
  const envTenantId = process.env["NEON_TENANT_ID"];

  if (envTenantId) {
    console.log(`Using tenant from NEON_TENANT_ID: ${envTenantId}\n`);
    await getTenantOrFail(envTenantId); // validate it exists
    tenantId = envTenantId;
  } else {
    const { tenant } = await getFirstTenantWithTimelines();
    console.log(`Auto-discovered tenant: ${tenant.tenant_id}\n`);
    tenantId = tenant.tenant_id;
  }

  const timelines = await sdk.timelines.list(tenantId);

  console.log(`Tenant   : ${tenantId}`);
  console.log(`Timelines: ${timelines.length}\n`);

  console.table(
    timelines.map((t) => ({
      timeline_id: t.timeline_id,
      state: typeof t.state === "string" ? t.state : "Broken",
      last_record_lsn: t.last_record_lsn,
      pg_version: t.pg_version,
      ancestor: t.ancestor_timeline_id ?? "—",
    }))
  );

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
