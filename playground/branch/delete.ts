/**
 * Delete a Branch timeline. IRREVERSIBLE.
 *
 * Only the specified branch timeline is deleted.
 * The project, root Bootstrap Timeline, and all other timelines are untouched.
 *
 * Endpoint: DELETE /v1/tenant/:project_id/timeline/:branch_timeline_id
 *
 * Both NEON_PROJECT_ID and NEON_BRANCH_ID must be set to prevent accidental
 * deletion of the wrong branch.
 *
 * Run: NEON_PROJECT_ID=<id> NEON_BRANCH_ID=<branch-timeline-id> npx tsx playground/branch/delete.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { NotFoundError } from "../../src/index.js";

async function main() {
  console.log("=== Branch Delete ===\n");

  const projectId = process.env["NEON_PROJECT_ID"];
  const branchTimelineId = process.env["NEON_BRANCH_ID"];

  if (!projectId || !branchTimelineId) {
    throw new Error(
      "Both NEON_PROJECT_ID and NEON_BRANCH_ID must be set.\n" +
        "Example:\n" +
        "  NEON_PROJECT_ID=<id> NEON_BRANCH_ID=<branch-timeline-id> " +
        "npx tsx playground/branch/delete.ts"
    );
  }

  const sdk = getSdk();

  // Confirm the branch exists and is actually a branch (not the root)
  try {
    await sdk.projects.getBranch(projectId, branchTimelineId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      throw new Error(
        `Branch not found: project=${projectId} branch=${branchTimelineId}. ` +
          "Is the ID correct? Is this a branch timeline (not the root)?",
      );
    }
    throw err;
  }

  console.log(`Project ID : ${projectId}`);
  console.log(`Branch ID  : ${branchTimelineId}`);
  console.log("This operation is irreversible.\n");

  await sdk.projects.deleteBranch(projectId, branchTimelineId);

  console.log(`✓ Branch ${branchTimelineId} deleted.`);
  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
