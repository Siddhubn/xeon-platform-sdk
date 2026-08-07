import "dotenv/config";

import { ConfigurationError } from "./errors/index.js";

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface StorageConfig {
  readonly controllerUrl: string;
  /**
   * Pageserver base URL.
   * Required when PageserverClient is implemented; optional for current SDK usage.
   */
  readonly pageserverUrl: string;
  /**
   * Endpoint storage base URL.
   * Required when EndpointStorageClient is implemented; optional for current SDK usage.
   */
  readonly endpointStorageUrl: string;
}

export interface PostgresConfig {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
}

export interface MinioConfig {
  readonly endpoint: string;
  readonly port: number;
  readonly accessKey: string;
  readonly secretKey: string;
  readonly bucket: string;
  readonly ssl: boolean;
}

export interface SDKConfig {
  readonly storage: StorageConfig;
  readonly postgres: PostgresConfig;
  readonly minio: MinioConfig;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function requireEnv(key: string): string {
  const value = process.env[key];
  if (value === undefined || value.trim() === "") {
    throw new ConfigurationError(
      `Missing required environment variable: "${key}". ` +
        `Please set it in your environment or .env file.`
    );
  }
  return value.trim();
}

function requireEnvInt(key: string): number {
  const raw = requireEnv(key);
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new ConfigurationError(
      `Environment variable "${key}" must be a positive integer, got: "${raw}".`
    );
  }
  return parsed;
}

function requireEnvBool(key: string): boolean {
  const raw = requireEnv(key);
  const lower = raw.toLowerCase();
  if (lower === "true") return true;
  if (lower === "false") return false;
  throw new ConfigurationError(
    `Environment variable "${key}" must be "true" or "false", got: "${raw}".`
  );
}

// ---------------------------------------------------------------------------
// Config assembly
// ---------------------------------------------------------------------------

function buildConfig(): SDKConfig {
  const storage: StorageConfig = Object.freeze({
    controllerUrl: requireEnv("STORAGE_CONTROLLER_URL"),
    pageserverUrl: requireEnv("PAGESERVER_URL"),
    endpointStorageUrl: requireEnv("ENDPOINT_STORAGE_URL"),
  });

  const postgres: PostgresConfig = Object.freeze({
    host: requireEnv("POSTGRES_HOST"),
    port: requireEnvInt("POSTGRES_PORT"),
    user: requireEnv("POSTGRES_USER"),
    password: requireEnv("POSTGRES_PASSWORD"),
    database: requireEnv("POSTGRES_DATABASE"),
  });

  const minio: MinioConfig = Object.freeze({
    endpoint: requireEnv("MINIO_ENDPOINT"),
    port: requireEnvInt("MINIO_PORT"),
    accessKey: requireEnv("MINIO_ACCESS_KEY"),
    secretKey: requireEnv("MINIO_SECRET_KEY"),
    bucket: requireEnv("MINIO_BUCKET"),
    ssl: requireEnvBool("MINIO_SSL"),
  });

  return Object.freeze({ storage, postgres, minio });
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export const config: Readonly<SDKConfig> = buildConfig();
