/**
 * Get full details for a Branch timeline.
 *
 * Returns Branch metadata including the ancestor timeline ID, branch LSN,
 * shard-zero TimelineInfo, and cross-shard describe result.
 *
 * Endpoints:
 *   GET /v1/tenant/:project_id/timeline                        (list + filter)
 *   GET /control/v1/tenant/:project_id/timeline/:branch_id     (cross-shard describe)
 * Returns: Branch
 *
 * Discovery priority:
 *   1. NEON_PROJECT_ID + NEON_BRANCH_ID environment variables (explicit)
 *   2. NEON_PROJECT_ID alone → auto-discover first branch in that project
 *   3. Auto-discover the first project with at least one branch
 *
 * Run: npx tsx playground/branch/get.ts
 * Run: NEON_PROJECT_ID=<id> npx tsx playground/branch/get.ts
 * Run: NEON_PROJECT_ID=<id> NEON_BRANCH_ID=<branch-timeline-id> npx tsx playground/branch/get.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { getFirstTenant } from "../shared/tenant-helper.js";
import { getFirstBranch } from "../shared/branch-helper.js";

async function main() {
  console.log("=== Branch Get ===\n");

  const sdk = getSdk();
  const envProjectId = process.env["NEON_PROJECT_ID"];
  const envBranchId = process.env["NEON_BRANCH_ID"];

  let projectId: string;
  let branchTimelineId: string;

  if (envProjectId && envBranchId) {
    console.log(`Using project from NEON_PROJECT_ID: ${envProjectId}`);
    console.log(`Using branch  from NEON_BRANCH_ID : ${envBranchId}\n`);
    projectId = envProjectId;
    branchTimelineId = envBranchId;
  } else if (envProjectId) {
    console.log(`Using project from NEON_PROJECT_ID: ${envProjectId}`);
    projectId = envProjectId;
    const first = await getFirstBranch(projectId);
    console.log(`Auto-discovered branch: ${first.branchTimelineId}\n`);
    branchTimelineId = first.branchTimelineId;
  } else {
    // Auto-discover first project that has a branch
    const tenants = await sdk.tenants.list();
    let found = false;
    for (const tenant of tenants) {
      const branches = await sdk.projects.listBranches(tenant.tenant_id);
      if (branches.length > 0) {
        projectId = tenant.tenant_id;
        branchTimelineId = branches[0]!.branchTimelineId;
        console.log(`Auto-discovered project: ${projectId}`);
        console.log(`Auto-discovered branch : ${branchTimelineId}\n`);
        found = true;
        break;
      }
    }
    if (!found) {
      const tenant = await getFirstTenant();
      throw new Error(
        `No project with branches found. ` +
          `Create a branch first: NEON_PROJECT_ID=${tenant.tenant_id} npx tsx playground/branch/create.ts`
      );
    }
  }

  const branch = await sdk.projects.getBranch(projectId!, branchTimelineId!);

  // ── Branch info ──────────────────────────────────────────────────────────
  console.log(`Project ID         : ${branch.projectId}`);
  console.log(`Branch Timeline ID : ${branch.branchTimelineId}`);
  console.log(`Ancestor Timeline  : ${branch.ancestorTimelineId}`);
  console.log(`Ancestor LSN       : ${branch.ancestorLsn ?? "(tip)"}`);
  console.log(`PG version         : ${branch.pgVersion}`);
  console.log(`State              : ${typeof branch.timeline.state === "string" ? branch.timeline.state : "Broken"}`);
  console.log(`Last record LSN    : ${branch.timeline.last_record_lsn}`);

  // ── Cross-shard detail ───────────────────────────────────────────────────
  console.log(`\nCross-shard detail (${branch.detail.shards.length} shard(s)):`);
  console.table(
    branch.detail.shards.map((s) => ({
      shard: s.tenant_id,
      state: typeof s.state === "string" ? s.state : "Broken",
      last_record_lsn: s.last_record_lsn,
      remote_consistent_lsn: s.remote_consistent_lsn,
    }))
  );

  if (branch.detail.image_consistent_lsn !== undefined) {
    console.log(`image_consistent_lsn: ${branch.detail.image_consistent_lsn}`);
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
