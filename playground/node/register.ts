/**
 * Register a new pageserver node with the Storage Controller.
 *
 * Endpoint: POST /control/v1/node  (Storage Controller, Infra scope)
 * Request:  NodeRegisterRequest
 * Response: 200 OK, empty body
 *
 * This operation is typically performed by the pageserver itself on startup.
 * Running this script manually is useful for re-registering a node after an
 * address change, or for testing the registration path against a live cluster.
 *
 * Required environment variables:
 *   NEON_NODE_ID         — numeric node ID to register
 *   NEON_HTTP_ADDR       — pageserver HTTP listen address (e.g. "pageserver-1")
 *   NEON_HTTP_PORT       — pageserver HTTP listen port   (e.g. "9898")
 *   NEON_PG_ADDR         — pageserver PG listen address  (e.g. "pageserver-1")
 *   NEON_PG_PORT         — pageserver PG listen port     (e.g. "64000")
 *
 * Optional environment variables:
 *   NEON_AZ              — availability zone ID          (default: "")
 *   NEON_GRPC_ADDR       — gRPC listen address
 *   NEON_GRPC_PORT       — gRPC listen port
 *   NEON_HTTPS_PORT      — HTTPS listen port
 *   NEON_NODE_IP         — reachable IP address (for DNS update in Hadron)
 *
 * Run: NEON_NODE_ID=1 NEON_HTTP_ADDR=ps1 NEON_HTTP_PORT=9898 \
 *        NEON_PG_ADDR=ps1 NEON_PG_PORT=64000 \
 *        npx tsx playground/node/register.ts
 */
/// <reference types="node" />
import { getSdk } from "../shared/sdk.js";
import type { NodeRegisterRequest } from "../../src/index.js";

function requireEnvInt(key: string): number {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === "") {
    throw new Error(`Required environment variable ${key} is not set.`);
  }
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${key} must be a non-negative integer, got: "${raw}"`);
  }
  return parsed;
}

function requireEnv(key: string): string {
  const val = process.env[key];
  if (val === undefined || val.trim() === "") {
    throw new Error(`Required environment variable ${key} is not set.`);
  }
  return val.trim();
}

function optEnvInt(key: string): number | undefined {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === "") return undefined;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${key} must be a non-negative integer when set, got: "${raw}"`);
  }
  return parsed;
}

function optEnv(key: string): string | undefined {
  const val = process.env[key];
  return val !== undefined && val.trim() !== "" ? val.trim() : undefined;
}

async function main() {
  console.log("=== Node Register ===\n");

  const sdk = getSdk();

  const request: NodeRegisterRequest = {
    node_id:              requireEnvInt("NEON_NODE_ID"),
    listen_http_addr:     requireEnv("NEON_HTTP_ADDR"),
    listen_http_port:     requireEnvInt("NEON_HTTP_PORT"),
    listen_pg_addr:       requireEnv("NEON_PG_ADDR"),
    listen_pg_port:       requireEnvInt("NEON_PG_PORT"),
    availability_zone_id: optEnv("NEON_AZ") ?? "",
    // optional fields — omit when not provided
    ...(optEnv("NEON_GRPC_ADDR")  !== undefined ? { listen_grpc_addr:  optEnv("NEON_GRPC_ADDR")  } : {}),
    ...(optEnvInt("NEON_GRPC_PORT") !== undefined ? { listen_grpc_port: optEnvInt("NEON_GRPC_PORT") } : {}),
    ...(optEnvInt("NEON_HTTPS_PORT") !== undefined ? { listen_https_port: optEnvInt("NEON_HTTPS_PORT") } : {}),
    ...(optEnv("NEON_NODE_IP")    !== undefined ? { node_ip_addr:      optEnv("NEON_NODE_IP")    } : {}),
  };

  console.log("Registering node:");
  console.log(`  node_id          : ${request.node_id}`);
  console.log(`  listen_http_addr : ${request.listen_http_addr}:${request.listen_http_port}`);
  console.log(`  listen_pg_addr   : ${request.listen_pg_addr}:${request.listen_pg_port}`);
  if (request.listen_grpc_addr !== undefined) {
    console.log(`  listen_grpc_addr : ${request.listen_grpc_addr}:${request.listen_grpc_port ?? "(port not set)"}`);
  }
  if (request.listen_https_port !== undefined) {
    console.log(`  listen_https_port: ${request.listen_https_port}`);
  }
  console.log(`  availability_zone: ${request.availability_zone_id || "(not set)"}`);
  if (request.node_ip_addr !== undefined) {
    console.log(`  node_ip_addr     : ${request.node_ip_addr}`);
  }
  console.log();

  await sdk.nodes.register(request);

  // Confirm by fetching the node back
  const node = await sdk.nodes.get(request.node_id);
  console.log("Node registered and confirmed:");
  console.log(`  node_id      : ${node.id}`);
  console.log(`  availability : ${node.availability}`);
  console.log(`  scheduling   : ${node.scheduling}`);
  console.log(`  HTTP address : ${node.listen_http_addr}:${node.listen_http_port}`);
  console.log(`  PG address   : ${node.listen_pg_addr}:${node.listen_pg_port}`);
  console.log(`  gRPC address : ${node.listen_grpc_addr}:${node.listen_grpc_port}`);
  console.log(`  AZ           : ${node.availability_zone_id || "(not set)"}`);

  console.log("\n✓ Success.");
}

main().catch((err: unknown) => {
  console.error("✗ Failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
