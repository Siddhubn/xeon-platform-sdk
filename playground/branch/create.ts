/**
 * Create a new Branch timeline within a Project.
 *
 * A Branch is a Timeline created from an existing ancestor timeline using
 * TimelineCreateRequestBranch. The project's root Bootstrap Timeline is not
 * affected.
 *
 * Endpoint: POST /v1/tenant/:project_id/timeline
 * Returns:  BranchCreateResult
 *
 * Discovery priority for project:
 *   1. NEON_PROJECT_ID environment variable
 *   2. Auto-discover the first project that has a root timeline
 *
 * Override ancestor:
 *   NEON_TIMELINE_ID — use this timeline as the branch ancestor (requires NEON_PROJECT_ID)
 *
 * Optional name:
 *   NEON_BRANCH_NAME — assign a human-readable name to the branch
 *
 * The created branch is NOT automatically deleted.
 * Use playground/branch/lifecycle.ts for a create-then-delete workflow.
 *
 * Run: npx tsx playground/branch/create.ts
 * Run: NEON_PROJECT_ID=<id> npx tsx playground/branch/create.ts
 * Run: NEON_PROJECT_ID=<id> NEON_TIMELINE_ID=<ancestor-id> npx tsx playground/branch/create.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { getFirstTenant } from "../shared/tenant-helper.js";
import { getFirstTimeline } from "../shared/timeline-helper.js";

async function main() {
  console.log("=== Branch Create ===\n");

  const sdk = getSdk();
  const envProjectId = process.env["NEON_PROJECT_ID"];
  const envTimelineId = process.env["NEON_TIMELINE_ID"];
  const branchName = process.env["NEON_BRANCH_NAME"];

  let projectId: string;
  let ancestorTimelineId: string;

  if (envProjectId) {
    console.log(`Using project from NEON_PROJECT_ID: ${envProjectId}`);
    projectId = envProjectId;
  } else {
    const tenant = await getFirstTenant();
    console.log(`Auto-discovered project: ${tenant.tenant_id}`);
    projectId = tenant.tenant_id;
  }

  if (envTimelineId) {
    console.log(`Using ancestor from NEON_TIMELINE_ID: ${envTimelineId}\n`);
    ancestorTimelineId = envTimelineId;
  } else {
    const first = await getFirstTimeline(projectId);
    console.log(`Auto-discovered ancestor timeline: ${first.timeline_id}\n`);
    ancestorTimelineId = first.timeline_id;
  }

  const result = await sdk.projects.createBranch({
    projectId,
    ancestorTimelineId,
    ...(branchName !== undefined ? { name: branchName } : {}),
  });

  console.log("Branch created:");
  console.log(`  Project ID        : ${result.projectId}`);
  console.log(`  Branch Timeline ID: ${result.branchTimelineId}`);
  console.log(`  Ancestor Timeline : ${result.ancestorTimelineId}`);
  console.log(`  Ancestor LSN      : ${result.ancestorLsn ?? "(tip)"}`);
  console.log(`  PG version        : ${result.pgVersion}`);
  if (result.name !== undefined) {
    console.log(`  Name              : ${result.name}`);
  }

  console.log("\n✓ Success.");
  console.log(`  (branch ${result.branchTimelineId} remains — delete manually or use lifecycle.ts)`);
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
