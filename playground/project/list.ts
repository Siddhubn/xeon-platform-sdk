/**
 * List all Projects on the cluster as ProjectSummary[].
 *
 * Internally:
 *   1. GET /control/v1/tenant  — list all tenants
 *   2. GET /v1/tenant/:id/timeline  — probe each tenant's timelines (concurrent)
 *   3. Return ProjectSummary[] — one entry per tenant, fault-tolerant
 *
 * Tenants with no timelines appear with timelineId = null and timelineCount = 0.
 * A single unreachable tenant does not fail the whole request.
 *
 * Discovery: automatic (no environment variables required).
 *
 * Run: npx tsx playground/project/list.ts
 * Run: NEON_PROJECT_ID=<id>  npx tsx playground/project/list.ts   (highlights a specific project)
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import type { ProjectSummary } from "../../src/index.js";

async function main() {
  console.log("=== Project List ===\n");

  const sdk = getSdk();
  const highlightId = process.env["NEON_PROJECT_ID"];

  const projects = await sdk.projects.list();

  console.log(`Projects found: ${projects.length}\n`);

  if (projects.length === 0) {
    console.log("No projects on this cluster.");
    console.log("  Create one with: npx tsx playground/project/create.ts");
    return;
  }

  // Friendly table — every row is a ProjectSummary
  console.table(
    projects.map((p: ProjectSummary) => ({
      projectId:     p.projectId,
      timelineId:    p.timelineId ?? "—",
      timelineCount: p.timelineCount,
      pgVersion:     p.pgVersion ?? "—",
      policy:        JSON.stringify(p.policy),
      stripeSize:    p.stripeSize,
      physicalSize:  p.physicalSize ?? "—",
    }))
  );

  // If a specific project ID was provided, print its full summary
  if (highlightId) {
    const match = projects.find((p) => p.projectId === highlightId);
    if (match) {
      console.log(`\nProject ${highlightId} details:`);
      console.log(JSON.stringify(match, null, 2));
    } else {
      console.log(`\n⚠  Project ${highlightId} not found in list.`);
    }
  }

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
