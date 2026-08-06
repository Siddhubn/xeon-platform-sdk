/**
 * Tenant lifecycle integration test.
 *
 * Exercises the full create → get → describe → delete sequence on a temporary
 * tenant. Verifies that the tenant is unreachable after deletion.
 * Never mutates existing cluster data.
 *
 * Run: npx tsx playground/tenant/lifecycle.ts
 */
import { NotFoundError } from "../../src/index.js";
import { getSdk } from "../shared/sdk.js";
import {
  createTemporaryTenant,
  cleanupTemporaryTenant,
} from "../shared/tenant-helper.js";

function pass(step: string): void {
  console.log(`  ✓ PASS  ${step}`);
}

async function main() {
  console.log("=== Tenant Lifecycle ===\n");

  const sdk = getSdk();
  let tenantId = "";

  try {
    // Step 1: Create
    process.stdout.write("  → createTemporaryTenant()  ");
    const { tenantId: id, response } = await createTemporaryTenant();
    tenantId = id;
    pass(`created ${tenantId} (${response.shards.length} shard(s))`);

    // Step 2: Get (live pageserver state)
    process.stdout.write("  → sdk.tenants.get()        ");
    const info = await sdk.tenants.get(tenantId);
    pass(`state=${info.state.slug}, attachment=${info.attachment_status.slug}`);

    // Step 3: Describe (admin surface)
    process.stdout.write("  → sdk.tenants.describe()   ");
    const detail = await sdk.tenants.describe(tenantId);
    pass(`${detail.shards.length} shard(s), policy=${JSON.stringify(detail.policy)}`);

    // Step 4: Delete
    process.stdout.write("  → sdk.tenants.delete()     ");
    await sdk.tenants.delete(tenantId);
    pass(`deleted ${tenantId}`);

    // Step 5: Verify NotFoundError
    process.stdout.write("  → verify NotFoundError     ");
    let notFoundThrown = false;
    try {
      await sdk.tenants.get(tenantId);
    } catch (err) {
      if (err instanceof NotFoundError) {
        notFoundThrown = true;
      } else {
        throw err;
      }
    }
    if (!notFoundThrown) {
      throw new Error("Expected NotFoundError after deletion — tenant still reachable");
    }
    pass("NotFoundError confirmed after deletion");

    console.log("\n=== Lifecycle test PASSED ===");
  } finally {
    // Cleanup: safe to call even if tenant was already deleted in step 4
    if (tenantId) {
      await cleanupTemporaryTenant(tenantId);
    }
  }
}

main().catch((err: unknown) => {
  console.error("\n✗ FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
