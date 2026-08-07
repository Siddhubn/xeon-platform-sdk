/// <reference types="node" />
/**
 * Create a new Project — one Tenant + one Bootstrap Timeline — in a single call.
 *
 * A Project is the highest-level primitive in the Neon Platform SDK:
 *
 *   Tenant   = storage unit (holds all page data for the database cluster)
 *   Timeline = branch (the root WAL history — equivalent to a Postgres instance)
 *   Project  = Tenant + Bootstrap Timeline
 *
 * This script delegates entirely to sdk.projects.create(), which:
 *   1. Creates a Tenant with a random ID
 *   2. Polls until the Tenant becomes Active
 *   3. Creates a Bootstrap Timeline
 *   4. Returns both created objects
 *
 * If timeline creation fails, the Tenant is automatically deleted.
 * The caller never needs to coordinate two SDK calls manually.
 *
 * Run: npx tsx playground/project/create.ts
 */
import { getSdk } from "../shared/sdk.js";

async function main() {
  console.log("=== Project Create ===\n");

  const sdk = getSdk();

  console.log("Creating Project...");

  const project = await sdk.projects.create();

  console.log("\nTenant created:");
  console.log(`  Tenant ID  : ${project.tenantId}`);
  console.log(
    `  State      : ${
      "slug" in project.tenant.state ? project.tenant.state.slug : "Broken"
    }`
  );
  console.log(`  Attachment : ${project.tenant.attachment_status.slug}`);

  console.log("\nTimeline created:");
  console.log(`  Timeline ID     : ${project.timelineId}`);
  console.log(`  PG version      : ${project.timeline.pg_version}`);
  console.log(`  Last record LSN : ${project.timeline.last_record_lsn}`);

  console.log("\nFinal IDs:");
  console.log(`  Tenant   : ${project.tenantId}`);
  console.log(`  Timeline : ${project.timelineId}`);

  console.log("\n✓ Success.");
  console.log("  (tenant and timeline remain on the cluster — delete manually if needed)");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
