import { NotFoundError } from "../../src/index.js";
import type {
  TenantDescribeResponse,
  TenantCreateResponse,
  TenantId,
} from "../../src/index.js";
import { getSdk } from "./sdk.js";
import { generateTenantId } from "./random.js";

// ---------------------------------------------------------------------------
// Discovery helpers
// ---------------------------------------------------------------------------

/**
 * Returns the first tenant from sdk.tenants.list().
 *
 * Throws a descriptive error if the cluster has no tenants, so callers get
 * a clear message instead of a confusing undefined-access error.
 */
export async function getFirstTenant(): Promise<TenantDescribeResponse> {
  const sdk = getSdk();
  const tenants = await sdk.tenants.list();

  const first = tenants[0];
  if (first === undefined) {
    throw new Error(
      "No tenants found on this cluster. " +
        "Create one first with: npx tsx playground/tenant/create.ts"
    );
  }

  return first;
}

/**
 * Returns the first tenant that owns at least one timeline.
 *
 * Lists all tenants, then probes every tenant concurrently using
 * sdk.timelines.list(). Returns as soon as one tenant with timelines is
 * found. If no tenant has timelines, throws an informative error.
 *
 * Why concurrent? On a real cluster the first tenant may legitimately have
 * zero timelines while another tenant does. Probing sequentially would be
 * slow; probing concurrently with Promise.all finds the right tenant quickly.
 */
export async function getFirstTenantWithTimelines(): Promise<{
  tenant: TenantDescribeResponse;
  tenantId: TenantId;
}> {
  const sdk = getSdk();
  const tenants = await sdk.tenants.list();

  if (tenants.length === 0) {
    throw new Error(
      "No tenants found on this cluster. " +
        "Create one first with: npx tsx playground/tenant/create.ts"
    );
  }

  // Probe all tenants concurrently — each resolves to the tenant or null.
  const results = await Promise.all(
    tenants.map(async (tenant) => {
      try {
        const timelines = await sdk.timelines.list(tenant.tenant_id);
        if (timelines.length > 0) {
          return tenant;
        }
      } catch {
        // If listing timelines fails for a tenant, skip it gracefully.
      }
      return null;
    })
  );

  const match = results.find((r): r is TenantDescribeResponse => r !== null);
  if (match === undefined) {
    throw new Error(
      "No tenant with timelines exists on this cluster. " +
        "Ensure at least one tenant has a timeline before running timeline scripts."
    );
  }

  return { tenant: match, tenantId: match.tenant_id };
}

/**
 * Fetches a tenant by ID and throws a readable error if it does not exist.
 *
 * Uses sdk.tenants.get() which returns the live pageserver state (TenantInfo).
 * Use sdk.tenants.describe() directly if you need the admin view.
 */
export async function getTenantOrFail(id: TenantId) {
  const sdk = getSdk();
  try {
    return await sdk.tenants.get(id);
  } catch (err) {
    if (err instanceof NotFoundError) {
      throw new Error(`Tenant not found: ${id}. Does it exist on this cluster?`);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Lifecycle helpers
// ---------------------------------------------------------------------------

/**
 * Generates a random tenant ID, creates the tenant, and returns both the ID
 * and the creation response.
 *
 * Use this for lifecycle tests that need an isolated tenant. Always pair with
 * cleanupTemporaryTenant() in a finally block.
 */
export async function createTemporaryTenant(): Promise<{
  tenantId: TenantId;
  response: TenantCreateResponse;
}> {
  const sdk = getSdk();
  const tenantId = generateTenantId();
  const response = await sdk.tenants.create({ new_tenant_id: tenantId });
  return { tenantId, response };
}

/**
 * Deletes a tenant, silently ignoring NotFoundError.
 *
 * Safe to call multiple times (idempotent cleanup). Use in finally blocks
 * after createTemporaryTenant() so the tenant is always removed even if
 * the test body throws.
 */
export async function cleanupTemporaryTenant(id: TenantId): Promise<void> {
  const sdk = getSdk();
  try {
    await sdk.tenants.delete(id);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return; // already gone — that's fine
    }
    throw err;
  }
}
