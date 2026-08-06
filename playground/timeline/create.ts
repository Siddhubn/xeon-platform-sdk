/// <reference types="node" />
/**
 * Create a new root (Bootstrap) timeline for a tenant.
 *
 * Endpoint: POST /v1/tenant/:tenant_id/timeline  (returns 201 Created)
 * Returns:  TimelineCreateResponseStorcon
 *
 * Discovery priority for tenant:
 *   1. NEON_TENANT_ID environment variable
 *   2. Auto-discover the first tenant with timelines (or any tenant if none exist)
 *
 * A random timeline ID is generated on each run. The created timeline is NOT
 * automatically deleted — use playground/timeline/lifecycle.ts for a
 * create-then-delete workflow.
 *
 * Run: npx tsx playground/timeline/create.ts
 * Run: NEON_TENANT_ID=<id> npx tsx playground/timeline/create.ts
 */
import { getFirstTenant, getTenantOrFail } from "../shared/tenant-helper.js";
import { createTemporaryTimeline } from "../shared/timeline-helper.js";

async function main() {
  console.log("=== Timeline Create ===\n");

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

  const { timelineId, response } = await createTemporaryTimeline(tenantId);

  console.log(`Timeline created : ${timelineId}`);
  console.log(`Tenant ID        : ${tenantId}`);
  console.log(`PG version       : ${response.pg_version}`);
  console.log(`State            : ${typeof response.state === "string" ? response.state : "Broken"}`);
  console.log(`Last record LSN  : ${response.last_record_lsn}`);

  if (response.safekeepers !== null && response.safekeepers !== undefined) {
    console.log(`Safekeepers      : ${response.safekeepers.safekeepers.map((s) => s.hostname).join(", ")}`);
  }

  console.log("\n✓ Success.");
  console.log(`  (timeline ${timelineId} remains — delete manually or use lifecycle.ts)`);
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
