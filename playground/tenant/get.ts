/**
 * Get a single tenant — live pageserver state.
 *
 * Endpoint: GET /v1/tenant/:tenant_id  (Virtual Pageserver passthrough)
 * Returns:  TenantInfo
 *
 * Automatically uses the first tenant on the cluster.
 * Run: npx tsx playground/tenant/get.ts
 */
import { getFirstTenant, getTenantOrFail } from "../shared/tenant-helper.js";

async function main() {
  console.log("=== Tenant Get ===\n");

  const first = await getFirstTenant();
  const tenant = await getTenantOrFail(first.tenant_id);

  console.log(`Tenant ID : ${tenant.id}`);
  console.log(`State     : ${tenant.state.slug}`);
  console.log(`Attachment: ${tenant.attachment_status.slug}`);
  console.log(`Generation: ${tenant.generation}`);

  if (tenant.current_physical_size !== undefined) {
    console.log(`Phys size : ${tenant.current_physical_size} bytes`);
  }
  if (tenant.gc_blocking !== undefined) {
    console.log(`GC blocked: ${tenant.gc_blocking}`);
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
