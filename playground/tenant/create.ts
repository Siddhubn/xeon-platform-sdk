/**
 * Create a new tenant with a randomly generated ID.
 *
 * Endpoint: POST /v1/tenant
 * Returns:  TenantCreateResponse — shard placement assignments.
 *
 * Each run generates a fresh tenant ID — no manual editing required.
 * Run: npx tsx playground/tenant/create.ts
 */
import { createTemporaryTenant } from "../shared/tenant-helper.js";

async function main() {
  console.log("=== Tenant Create ===\n");

  const { tenantId, response } = await createTemporaryTenant();

  console.log(`Tenant ID      : ${tenantId}`);
  console.log(`Shards assigned: ${response.shards.length}\n`);

  console.table(
    response.shards.map((s) => ({
      shard_id: s.shard_id,
      node_id: s.node_id,
      generation: s.generation,
    }))
  );

  console.log("\n✓ Success.");
  console.log(`  (tenant ${tenantId} remains on the cluster — delete manually if needed)`);
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
