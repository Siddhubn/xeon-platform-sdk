import { randomBytes } from "node:crypto";

/**
 * Generates a random 32-character hex string suitable for use as a Neon TenantId.
 *
 * Uses Node's cryptographically secure `crypto.randomBytes` — no external
 * dependency, no duplicate logic across playground scripts.
 *
 * Example output: "a3f7c2d1b8e6049f5c3d7b1e2a4f8c9d"
 */
export function generateTenantId(): string {
  return randomBytes(16).toString("hex");
}
