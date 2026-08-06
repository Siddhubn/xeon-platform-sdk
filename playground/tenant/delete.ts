/**
 * Delete a tenant. IRREVERSIBLE — all timelines and data are permanently removed.
 *
 * Endpoint: DELETE /v1/tenant/:tenant_id
 *
 * Edit TENANT_ID below to specify which tenant to delete, or pipe an ID from
 * the environment variable NEON_TENANT_ID.
 *
 * Run: NEON_TENANT_ID=<id> npx tsx playground/tenant/delete.ts
 */
import { cleanupTemporaryTenant } from "../shared/tenant-helper.js";

async function main() {
  const tenantId = process.env["NEON_TENANT_ID"];
  if (!tenantId) {
    throw new Error(
      "Set NEON_TENANT_ID environment variable to the tenant you want to delete.\n" +
        "Example: NEON_TENANT_ID=abc123... npx tsx playground/tenant/delete.ts"
    );
  }

  console.log("=== Tenant Delete ===\n");
  console.log(`Tenant ID: ${tenantId}`);

  await cleanupTemporaryTenant(tenantId);

  console.log("\n✓ Success. Tenant deleted.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
