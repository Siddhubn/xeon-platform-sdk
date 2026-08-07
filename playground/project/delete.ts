/**
 * Delete a Project. IRREVERSIBLE — removes all timelines then the tenant.
 *
 * Workflow:
 *   1. List all timelines for the project
 *   2. Delete every timeline (waits until deletion completes; tolerates already-missing timelines)
 *   3. Delete the tenant
 *   4. Verify the tenant no longer exists
 *
 * NEON_PROJECT_ID must be set to prevent accidental deletion.
 *
 * Run: NEON_PROJECT_ID=<id> npx tsx playground/project/delete.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import { NotFoundError } from "../../src/index.js";

async function main() {
  console.log("=== Project Delete ===\n");

  const projectId = process.env["NEON_PROJECT_ID"];

  if (!projectId) {
    throw new Error(
      "NEON_PROJECT_ID must be set to avoid accidental deletion.\n" +
        "Example:\n" +
        "  NEON_PROJECT_ID=<id> npx tsx playground/project/delete.ts"
    );
  }

  const sdk = getSdk();

  // Confirm the project exists before starting deletion
  try {
    await sdk.tenants.describe(projectId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      throw new Error(`Project not found: ${projectId}. Does it exist on this cluster?`);
    }
    throw err;
  }

  console.log(`Deleting project: ${projectId}`);
  console.log("This operation is irreversible.\n");

  await sdk.projects.delete(projectId);

  // Verify deletion
  try {
    await sdk.tenants.get(projectId);
    throw new Error(`Project ${projectId} still exists after deletion — unexpected.`);
  } catch (err) {
    if (err instanceof NotFoundError) {
      console.log(`✓ Project ${projectId} no longer exists — deletion confirmed.`);
    } else {
      throw err;
    }
  }

  console.log("\n✓ Success. Project deleted.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
