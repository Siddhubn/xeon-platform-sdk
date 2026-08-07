/**
 * List all Branch timelines for a Project.
 *
 * Returns only branch timelines (ancestor_timeline_id !== null).
 * The project's root Bootstrap Timeline is excluded from this listing.
 *
 * Endpoint: GET /v1/tenant/:project_id/timeline  (then filtered client-side)
 * Returns:  BranchSummary[]
 *
 * Discovery priority:
 *   1. NEON_PROJECT_ID environment variable
 *   2. Auto-discover the first project on the cluster
 *
 * Run: npx tsx playground/branch/list.ts
 * Run: NEON_PROJECT_ID=<id> npx tsx playground/branch/list.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { getFirstTenant } from "../shared/tenant-helper.js";

async function main() {
  console.log("=== Branch List ===\n");

  const sdk = getSdk();
  const envProjectId = process.env["NEON_PROJECT_ID"];

  let projectId: string;

  if (envProjectId) {
    console.log(`Using project from NEON_PROJECT_ID: ${envProjectId}\n`);
    projectId = envProjectId;
  } else {
    const tenant = await getFirstTenant();
    console.log(`Auto-discovered project: ${tenant.tenant_id}\n`);
    projectId = tenant.tenant_id;
  }

  const branches = await sdk.projects.listBranches(projectId);

  console.log(`Project  : ${projectId}`);
  console.log(`Branches : ${branches.length}\n`);

  if (branches.length === 0) {
    console.log("No branches found for this project.");
    console.log("  Create one with: npx tsx playground/branch/create.ts");
    return;
  }

  console.table(
    branches.map((b) => ({
      branchTimelineId: b.branchTimelineId,
      ancestorTimelineId: b.ancestorTimelineId,
      ancestorLsn: b.ancestorLsn ?? "(tip)",
      pgVersion: b.pgVersion,
      state: typeof b.state === "string" ? b.state : "Broken",
      lastRecordLsn: b.lastRecordLsn,
    }))
  );

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
