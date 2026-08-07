/**
 * Branch lifecycle integration test.
 *
 * Exercises the full create → list → get → delete sequence for a Branch
 * timeline. Verifies the branch is absent from list() after deletion and
 * that the project's root Bootstrap Timeline is never affected.
 *
 * A Project (tenant + root timeline) is created for this test and torn down
 * in a finally block. The branch is also cleaned up in the finally block.
 *
 * Run: npx tsx playground/branch/lifecycle.ts
 * Run: NEON_PROJECT_ID=<id> npx tsx playground/branch/lifecycle.ts
 *
 * When NEON_PROJECT_ID is set the script reuses an existing project instead
 * of creating a new one (the project is NOT deleted on exit in that case).
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { cleanupTemporaryBranch } from "../shared/branch-helper.js";
import { NotFoundError } from "../../src/index.js";

function pass(step: string, detail = ""): void {
  const suffix = detail ? `  (${detail})` : "";
  console.log(`  ✓ PASS  ${step}${suffix}`);
}

async function main() {
  console.log("=== Branch Lifecycle ===\n");

  const sdk = getSdk();
  const envProjectId = process.env["NEON_PROJECT_ID"];

  let projectId = "";
  let rootTimelineId = "";
  let branchTimelineId = "";
  let ownProject = false;

  try {
    // ── Setup: resolve / create project ─────────────────────────────────
    if (envProjectId) {
      console.log(`Using project from NEON_PROJECT_ID: ${envProjectId}`);
      projectId = envProjectId;

      const timelines = await sdk.timelines.list(projectId);
      const root = timelines.find((t) => t.ancestor_timeline_id === null);
      if (root === undefined) {
        throw new Error(
          `Project ${projectId} has no root timeline. ` +
            "Ensure the project was created with sdk.projects.create()."
        );
      }
      rootTimelineId = root.timeline_id;
      console.log(`Root timeline: ${rootTimelineId}\n`);
    } else {
      process.stdout.write("  → sdk.projects.create()       ");
      const project = await sdk.projects.create();
      projectId = project.tenantId;
      rootTimelineId = project.timelineId;
      ownProject = true;
      pass(`created project ${projectId}`, `root=${rootTimelineId}`);
    }

    // ── Step 1: Create branch ────────────────────────────────────────────
    process.stdout.write("  → sdk.projects.createBranch() ");
    const result = await sdk.projects.createBranch({
      projectId,
      ancestorTimelineId: rootTimelineId,
      name: "lifecycle-test-branch",
    });
    branchTimelineId = result.branchTimelineId;
    pass(
      `created branch ${branchTimelineId}`,
      `ancestor=${result.ancestorTimelineId}, pg=${result.pgVersion}`
    );

    // ── Step 2: List — branch appears ────────────────────────────────────
    process.stdout.write("  → sdk.projects.listBranches() ");
    const branches = await sdk.projects.listBranches(projectId);
    const foundInList = branches.some((b) => b.branchTimelineId === branchTimelineId);
    if (!foundInList) {
      throw new Error(`Branch ${branchTimelineId} not found in listBranches() result`);
    }
    pass("branch appears in list", `${branches.length} branch(es) total`);

    // ── Step 3: List — root is excluded ──────────────────────────────────
    process.stdout.write("  → root excluded from list     ");
    const rootInBranches = branches.some((b) => b.branchTimelineId === rootTimelineId);
    if (rootInBranches) {
      throw new Error("Root Bootstrap Timeline must not appear in listBranches() result");
    }
    pass("root Bootstrap Timeline not in branch list");

    // ── Step 4: Get — full detail ─────────────────────────────────────────
    process.stdout.write("  → sdk.projects.getBranch()    ");
    const branch = await sdk.projects.getBranch(projectId, branchTimelineId);
    if (branch.branchTimelineId !== branchTimelineId) {
      throw new Error("getBranch() returned wrong timeline ID");
    }
    if (branch.ancestorTimelineId !== rootTimelineId) {
      throw new Error("getBranch() returned wrong ancestor timeline ID");
    }
    pass(
      "getBranch() returned correct detail",
      `${branch.detail.shards.length} shard(s)`
    );

    // ── Step 5: Delete branch ─────────────────────────────────────────────
    process.stdout.write("  → sdk.projects.deleteBranch() ");
    await sdk.projects.deleteBranch(projectId, branchTimelineId);
    pass(`deleted branch ${branchTimelineId}`);

    // ── Step 6: Verify branch is gone from list ───────────────────────────
    process.stdout.write("  → verify branch absent        ");
    const branchesAfter = await sdk.projects.listBranches(projectId);
    const stillPresent = branchesAfter.some((b) => b.branchTimelineId === branchTimelineId);
    if (stillPresent) {
      throw new Error(`Branch ${branchTimelineId} still present in list after deletion`);
    }
    pass("branch absent from list after deletion");

    // ── Step 7: getBranch() now throws NotFoundError ──────────────────────
    process.stdout.write("  → getBranch() throws NotFound ");
    let notFoundThrown = false;
    try {
      await sdk.projects.getBranch(projectId, branchTimelineId);
    } catch (err) {
      if (err instanceof NotFoundError) {
        notFoundThrown = true;
      } else {
        throw err;
      }
    }
    if (!notFoundThrown) {
      throw new Error("Expected NotFoundError from getBranch() after deletion");
    }
    pass("NotFoundError confirmed after deletion");

    // ── Step 8: Root timeline still intact ───────────────────────────────
    process.stdout.write("  → root still intact           ");
    const timelines = await sdk.timelines.list(projectId);
    const rootStillPresent = timelines.some((t) => t.timeline_id === rootTimelineId);
    if (!rootStillPresent) {
      throw new Error(
        `Root timeline ${rootTimelineId} was unexpectedly deleted during branch lifecycle`
      );
    }
    pass(`root ${rootTimelineId} still present`);

    console.log("\n=== Branch lifecycle test PASSED ===");
  } finally {
    // Clean up branch (safe even if already deleted in step 5)
    if (branchTimelineId) {
      await cleanupTemporaryBranch(projectId, branchTimelineId);
    }
    // Only tear down the project if we created it
    if (ownProject && projectId) {
      try { await sdk.projects.delete(projectId); } catch {}
    }
  }
}

main().catch((err: unknown) => {
  console.error("\n✗ FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
