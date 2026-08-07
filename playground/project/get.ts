/**
 * Get full details for a Project.
 *
 * Internally:
 *   1. GET /control/v1/tenant/:id       — tenant description (shards, policy, config)
 *   2. GET /v1/tenant/:id/timeline       — timeline list (shard-zero view)
 *   3. GET /control/v1/tenant/:id/timeline/:id — cross-shard describe of primary timeline
 *
 * Returns a Project combining tenant metadata, primary timeline detail,
 * timeline count, shard information, configuration, and policy.
 * If the project has no timelines, primaryTimeline is null.
 *
 * Discovery priority:
 *   1. NEON_PROJECT_ID environment variable (explicit)
 *   2. Auto-discover the first tenant on the cluster
 *
 * Run: npx tsx playground/project/get.ts
 * Run: NEON_PROJECT_ID=<id> npx tsx playground/project/get.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { getFirstTenant } from "../shared/tenant-helper.js";
import type { Project } from "../../src/index.js";

async function main() {
  console.log("=== Project Get ===\n");

  const sdk = getSdk();
  const envProjectId = process.env["NEON_PROJECT_ID"];

  let projectId: string;

  if (envProjectId) {
    console.log(`Using project from NEON_PROJECT_ID: ${envProjectId}\n`);
    projectId = envProjectId;
  } else {
    const tenant = await getFirstTenant();
    console.log(`Auto-discovered project (tenant): ${tenant.tenant_id}\n`);
    projectId = tenant.tenant_id;
  }

  const project: Project = await sdk.projects.get(projectId);

  // ── Tenant info ──────────────────────────────────────────────────────────
  console.log(`Project ID       : ${project.projectId}`);
  console.log(`Tenant ID        : ${project.tenant.tenant_id}`);
  console.log(`Shard count      : ${project.tenant.shards.length}`);
  console.log(`Stripe size      : ${project.tenant.stripe_size}`);
  console.log(`Policy           : ${JSON.stringify(project.tenant.policy)}`);

  // ── Timeline summary ─────────────────────────────────────────────────────
  console.log(`\nTimeline count   : ${project.timelineCount}`);
  console.log(`Primary timeline : ${project.primaryTimelineId ?? "none"}`);

  if (project.timelines.length > 0) {
    console.log("\nTimelines (shard-zero view):");
    console.table(
      project.timelines.map((t) => ({
        timeline_id:     t.timeline_id,
        state:           typeof t.state === "string" ? t.state : "Broken",
        pg_version:      t.pg_version,
        last_record_lsn: t.last_record_lsn,
        ancestor:        t.ancestor_timeline_id ?? "—",
      }))
    );
  }

  // ── Primary timeline cross-shard detail ──────────────────────────────────
  if (project.primaryTimeline !== null) {
    console.log(`\nPrimary timeline — cross-shard detail (${project.primaryTimeline.shards.length} shard(s)):`);
    console.table(
      project.primaryTimeline.shards.map((s) => ({
        shard:                  s.tenant_id,
        state:                  typeof s.state === "string" ? s.state : "Broken",
        last_record_lsn:        s.last_record_lsn,
        remote_consistent_lsn:  s.remote_consistent_lsn,
      }))
    );

    if (project.primaryTimeline.image_consistent_lsn !== undefined) {
      console.log(`image_consistent_lsn: ${project.primaryTimeline.image_consistent_lsn}`);
    }
  } else {
    console.log("\nNo timelines — project has no primary timeline.");
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
