/**
 * Describe a tenant — full administrative view from the Storage Controller.
 *
 * Endpoint: GET /control/v1/tenant/:tenant_id
 * Returns:  TenantDescribeResponse — shard placements, placement policy, config.
 *
 * This is different from tenant/get.ts which returns the live pageserver state.
 * describe() reads from the Storage Controller's in-memory state and does not
 * require the tenant to be actively attached to a pageserver.
 *
 * Automatically uses the first tenant on the cluster.
 * Run: npx tsx playground/tenant/describe.ts
 */
import { getSdk } from "../shared/sdk.js";
import { getFirstTenant } from "../shared/tenant-helper.js";

async function main() {
  console.log("=== Tenant Describe ===\n");

  const first = await getFirstTenant();
  const sdk = getSdk();
  const detail = await sdk.tenants.describe(first.tenant_id);

  console.log(`Tenant ID  : ${detail.tenant_id}`);
  console.log(`Stripe size: ${detail.stripe_size}`);
  console.log(`Policy     : ${JSON.stringify(detail.policy)}`);
  console.log(`Shards     : ${detail.shards.length}\n`);

  console.table(
    detail.shards.map((s) => ({
      shard_id: s.tenant_shard_id,
      node_attached: s.node_attached ?? "—",
      secondaries: s.node_secondary.join(", ") || "—",
      scheduling: s.scheduling_policy,
      reconciling: s.is_reconciling,
      last_error: s.last_error || "—",
    }))
  );

  const configKeys = Object.keys(detail.config) as Array<keyof typeof detail.config>;
  if (configKeys.length > 0) {
    console.log("\nTenant config overrides:");
    for (const key of configKeys) {
      console.log(`  ${key}: ${JSON.stringify(detail.config[key])}`);
    }
  } else {
    console.log("\nTenant config: (all defaults)");
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
