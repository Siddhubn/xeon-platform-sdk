/**
 * List all tenants.
 *
 * Endpoint: GET /control/v1/tenant  (Storage Controller administrative surface)
 * Returns:  TenantDescribeResponse[]
 *
 * Run: npx tsx playground/tenant/list.ts
 */
import { getSdk } from "../shared/sdk.js";

async function main() {
  console.log("=== Tenant List ===\n");

  const sdk = getSdk();
  const tenants = await sdk.tenants.list();

  console.log(`Found ${tenants.length} tenant(s):\n`);

  console.table(
    tenants.map((t) => ({
      tenant_id: t.tenant_id,
      shards: t.shards.length,
      policy: JSON.stringify(t.policy),
      stripe_size: t.stripe_size,
    }))
  );

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
