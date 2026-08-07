import { NotFoundError } from "../../src/index.js";
import type {
  TenantId,
  TimelineId,
  BranchCreateResult,
  BranchSummary,
} from "../../src/index.js";
import { getSdk } from "./sdk.js";

// ---------------------------------------------------------------------------
// Discovery helpers
// ---------------------------------------------------------------------------

/**
 * Returns all branch summaries for a project.
 *
 * Uses sdk.projects.listBranches() which filters out the root Bootstrap Timeline.
 * Throws a descriptive error if the project has no branches.
 */
export async function getBranchesOrFail(tenantId: TenantId): Promise<BranchSummary[]> {
  const sdk = getSdk();
  const branches = await sdk.projects.listBranches(tenantId);

  if (branches.length === 0) {
    throw new Error(
      `Project ${tenantId} has no branches. ` +
        "Create one with: npx tsx playground/branch/create.ts"
    );
  }

  return branches;
}

/**
 * Returns the first branch summary for a project.
 * Throws if no branches exist.
 */
export async function getFirstBranch(tenantId: TenantId): Promise<BranchSummary> {
  const branches = await getBranchesOrFail(tenantId);
  return branches[0]!;
}

// ---------------------------------------------------------------------------
// Lifecycle helpers
// ---------------------------------------------------------------------------

/**
 * Creates a temporary branch from the given ancestor timeline.
 * Always pair with cleanupTemporaryBranch() in a finally block.
 */
export async function createTemporaryBranch(
  projectId: TenantId,
  ancestorTimelineId: TimelineId,
  name?: string
): Promise<{ branchTimelineId: TimelineId; result: BranchCreateResult }> {
  const sdk = getSdk();
  const result = await sdk.projects.createBranch({
    projectId,
    ancestorTimelineId,
    name,
  });
  return { branchTimelineId: result.branchTimelineId, result };
}

/**
 * Deletes a branch timeline, silently ignoring NotFoundError.
 *
 * Safe to call multiple times (idempotent cleanup). Use in finally blocks
 * after createTemporaryBranch().
 */
export async function cleanupTemporaryBranch(
  projectId: TenantId,
  branchTimelineId: TimelineId
): Promise<void> {
  const sdk = getSdk();
  try {
    await sdk.projects.deleteBranch(projectId, branchTimelineId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return; // already gone — that's fine
    }
    throw err;
  }
}
