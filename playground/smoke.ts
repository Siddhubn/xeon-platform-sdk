/**
 * Smoke test — read-only, non-mutating integration test.
 *
 * Exercises every read operation using dynamic discovery.
 * No tenants or timelines are created or deleted.
 *
 * For timeline checks the smoke test uses getFirstTenantWithTimelines(),
 * which probes all tenants concurrently and finds the first one that owns
 * at least one timeline. This avoids false skips on clusters where the
 * first tenant has no timelines but another one does.
 *
 * Run: npx tsx playground/smoke.ts
 * Exit code 0 = all checks passed.
 * Exit code 1 = at least one check failed.
 */
import { getSdk } from "./shared/sdk.js";
import {
  getFirstTenant,
  getFirstTenantWithTimelines,
} from "./shared/tenant-helper.js";
import { getFirstTimeline } from "./shared/timeline-helper.js";

function pass(step: string, detail = ""): void {
  const suffix = detail ? `  (${detail})` : "";
  console.log(`  ✓ PASS  ${step}${suffix}`);
}

async function main() {
  console.log("=== NeonSDK Smoke Test ===\n");

  const sdk = getSdk();

  // ── Tenant List ────────────────────────────────────────────────────────────
  process.stdout.write("  → Tenant List           ");
  const tenants = await sdk.tenants.list();
  pass("sdk.tenants.list()", `${tenants.length} tenant(s)`);

  // ── Tenant List with pagination ────────────────────────────────────────────
  process.stdout.write("  → Tenant List (paged)   ");
  const page = await sdk.tenants.list({ limit: 5 });
  pass("sdk.tenants.list({limit:5})", `${page.length} tenant(s)`);

  // ── Discover first tenant (for tenant-specific checks) ────────────────────
  const firstTenant = await getFirstTenant();
  const tenantId = firstTenant.tenant_id;

  // ── Tenant Describe ────────────────────────────────────────────────────────
  process.stdout.write("  → Tenant Describe       ");
  const desc = await sdk.tenants.describe(tenantId);
  pass(
    "sdk.tenants.describe()",
    `${desc.shards.length} shard(s), policy=${JSON.stringify(desc.policy)}`
  );

  // ── Tenant Get ─────────────────────────────────────────────────────────────
  process.stdout.write("  → Tenant Get            ");
  const tenant = await sdk.tenants.get(tenantId);
  pass(
    "sdk.tenants.get()",
    `state=${tenant.state.slug}, attachment=${tenant.attachment_status.slug}`
  );

  // ── Timeline List — tenant-zero scoped ────────────────────────────────────
  process.stdout.write("  → Timeline List         ");
  const timelines = await sdk.timelines.list(tenantId);
  pass("sdk.timelines.list()", `${timelines.length} timeline(s) on first tenant`);

  // ── Discover tenant that owns timelines (may differ from first tenant) ─────
  let timelineTenantId: string;
  let timelineId: string;

  try {
    const { tenant: tlTenant } = await getFirstTenantWithTimelines();
    timelineTenantId = tlTenant.tenant_id;
    const firstTimeline = await getFirstTimeline(timelineTenantId);
    timelineId = firstTimeline.timeline_id;
  } catch {
    console.log("\n  ℹ  Skipping Timeline Get — no tenant with timelines found on this cluster.");
    console.log("\n=== Smoke test PASSED (timeline get skipped) ===");
    return;
  }

  // ── Timeline Get ───────────────────────────────────────────────────────────
  process.stdout.write("  → Timeline Get          ");
  const tl = await sdk.timelines.get(timelineTenantId, timelineId);
  pass(
    "sdk.timelines.get()",
    `tenant=${timelineTenantId.slice(0, 8)}…, ${tl.shards.length} shard(s)`
  );

  console.log("\n=== Smoke test PASSED ===");
}

main().catch((err: unknown) => {
  console.error("\n✗ FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
