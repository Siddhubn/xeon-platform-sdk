import { NeonSDK } from "../../src/index.js";

/**
 * Shared SDK instance for all playground integration scripts.
 *
 * Every playground file should call getSdk() rather than constructing
 * new NeonSDK() directly. This ensures a single instance is reused
 * within a script and makes it easy to swap the SDK configuration in
 * one place for all playground scripts.
 */

let instance: NeonSDK | undefined;

export function getSdk(): NeonSDK {
  if (!instance) {
    instance = new NeonSDK();
  }
  return instance;
}
