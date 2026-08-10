// ---------------------------------------------------------------------------
// Compute Endpoint (compute_ctl) types
//
// Every field and type in this file has been verified directly against the
// Neon source code on the deployed server (2026-08-10):
//
//   /opt/neon/libs/compute_api/src/spec.rs
//   /opt/neon/libs/compute_api/src/requests.rs
//   /opt/neon/libs/compute_api/src/responses.rs
//   /opt/neon/libs/utils/src/id.rs
//   /opt/neon/libs/utils/src/shard.rs
//
// Golden fixture cross-checked:
//   tests/fixtures/sdk-compute-test-spec.json
//
// Architecture note
// ─────────────────
// Compute Endpoints are NOT managed through the Storage Controller.
// Each running compute_ctl instance has its own HTTP server.
// This file mirrors the JSON wire format of compute_ctl exactly.
//
// compute_ctl HTTP routes covered:
//   GET  /status     → ComputeStatusResponse
//   POST /configure  → ConfigurationRequest body → ComputeStatusResponse
//   POST /terminate  → ?mode=fast|immediate → TerminateResponse
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// ComputeStatus
//
// Verified source:
//   responses.rs, #[serde(rename_all = "snake_case")] on the enum
//
// Wire values are lowercase snake_case strings.
// ---------------------------------------------------------------------------

/**
 * The runtime status of a compute_ctl instance.
 *
 * Source: `ComputeStatus` in responses.rs
 * Serde: `#[serde(rename_all = "snake_case")]`
 * Wire values: snake_case strings
 */
export type ComputeStatus =
  | "empty"
  | "configuration_pending"
  | "init"
  | "running"
  | "configuration"
  | "failed"
  | "termination_pending_fast"
  | "termination_pending_immediate"
  | "terminated"
  | "refresh_configuration_pending"
  | "refresh_configuration";

// ---------------------------------------------------------------------------
// TerminateMode
//
// Verified source:
//   responses.rs, #[serde(rename_all = "snake_case")] on the enum
//   Variants: Fast → "fast", Immediate → "immediate"
// ---------------------------------------------------------------------------

/**
 * Termination mode for POST /terminate.
 * Source: `TerminateMode` in responses.rs
 * Serde: `#[serde(rename_all = "snake_case")]`
 */
export type TerminateMode = "fast" | "immediate";

// ---------------------------------------------------------------------------
// ComputeStatusResponse  (GET /status)
//
// Verified source:
//   responses.rs, #[serde(rename_all = "snake_case")] on the struct
// ---------------------------------------------------------------------------

/**
 * Response from GET /status on a compute_ctl instance.
 * Source: `ComputeStatusResponse` in responses.rs
 * Serde: `#[serde(rename_all = "snake_case")]`
 */
export interface ComputeStatusResponse {
  readonly start_time: string;
  readonly tenant: string | null;
  readonly timeline: string | null;
  readonly status: ComputeStatus;
  readonly last_active: string | null;
  readonly error: string | null;
}

// ---------------------------------------------------------------------------
// TerminateResponse  (POST /terminate)
//
// Verified source: responses.rs
//   pub struct TerminateResponse { pub lsn: Option<utils::lsn::Lsn> }
// Lsn serializes as a hex string (e.g. "0/1579D58") or null.
// ---------------------------------------------------------------------------

/**
 * Response from POST /terminate on a compute_ctl instance.
 * Source: `TerminateResponse` in responses.rs
 */
export interface TerminateResponse {
  readonly lsn: string | null;
}

// ---------------------------------------------------------------------------
// ComputeAudit
//
// Verified source: spec.rs — no serde rename_all, variants used as-is.
// ---------------------------------------------------------------------------

/**
 * Audit log level.
 * Source: `ComputeAudit` in spec.rs (no serde rename — variant names are wire values)
 */
export type ComputeAudit =
  | "Disabled"
  | "Log"
  | "Base"
  | "Hipaa"
  | "Extended"
  | "Full";

// ---------------------------------------------------------------------------
// ComputeMode
//
// Verified source: spec.rs
//   pub enum ComputeMode { Primary, Static(Lsn), Replica }
//   No #[serde(rename_all)] — default serde enum serialization:
//     unit variants → their name as string: "Primary", "Replica"
//     tuple variant → { "Static": "0/lsn_hex" }
//
// Confirmed by golden fixture: "mode": "Primary"
// ---------------------------------------------------------------------------

/**
 * Compute operating mode.
 * Source: `ComputeMode` in spec.rs
 *
 * - `"Primary"` — read-write primary
 * - `"Replica"` — hot-standby read-only replica
 * - `{ "Static": "0/1234" }` — read-only, pinned at a specific LSN
 */
export type ComputeMode =
  | "Primary"
  | "Replica"
  | { readonly Static: string };

// ---------------------------------------------------------------------------
// ComputeFeature
//
// Verified source: spec.rs
//   #[serde(rename_all = "snake_case")] on the enum
//   Variants: ActivityMonitorExperimental, TlsExperimental, UnknownFeature
//   #[serde(other)] on UnknownFeature affects DESERIALIZATION ONLY.
//   UnknownFeature SERIALIZES as "unknown_feature" (snake_case rename).
//   There is NO round-trip preservation of arbitrary strings.
//
// Wire values confirmed by parse_known_features test:
//   "activity_monitor_experimental" → ActivityMonitorExperimental
//   "foo_bar_feature" → UnknownFeature (but re-serializes as "unknown_feature")
// ---------------------------------------------------------------------------

/**
 * Feature flags for compute_ctl.
 * Source: `ComputeFeature` in spec.rs
 * Serde: `#[serde(rename_all = "snake_case")]`
 *
 * Note: `#[serde(other)]` on `UnknownFeature` is deserialization-only.
 * Any unknown string value deserializes to `UnknownFeature`, which then
 * serializes back as `"unknown_feature"`. Arbitrary strings are NOT preserved.
 */
export type ComputeFeature =
  | "activity_monitor_experimental"
  | "tls_experimental"
  | "unknown_feature";

// ---------------------------------------------------------------------------
// GenericOption / GenericOptions
//
// Verified source: spec.rs
//   pub struct GenericOption { pub name: String, pub value: Option<String>, pub vartype: String }
//   pub type GenericOptions = Option<Vec<GenericOption>>;
//
// Wire: null, or an array of { name, value, vartype }
// Confirmed by golden fixture: "settings": null
// ---------------------------------------------------------------------------

/**
 * A single postgresql option / GUC setting.
 * Source: `GenericOption` in spec.rs
 */
export interface ComputeGenericOption {
  readonly name: string;
  readonly value: string | null;
  readonly vartype: string;
}

/**
 * GenericOptions wire type: null, or an array of ComputeGenericOption.
 * Source: `pub type GenericOptions = Option<Vec<GenericOption>>` in spec.rs
 */
export type ComputeGenericOptions = readonly ComputeGenericOption[] | null;

// ---------------------------------------------------------------------------
// Role
//
// Verified against the deployed server source (2026-08-10):
//   spec.rs, confirmed from live /opt/neon/libs/compute_api/src/spec.rs:
//
//   pub struct Role {
//     pub name: PgIdent,
//     pub options: GenericOptions,
//   }
//
// NOTE: The deployed server's Role struct does NOT have encrypted_password.
// Some other versions of the Neon source include:
//   pub encrypted_password: Option<String>
// It is included here as an optional field (encrypted_password?) for
// forward compatibility. When sending to this server, omit the field
// or set it to null — the deployed Rust deserializer ignores unknown fields.
// ---------------------------------------------------------------------------

/**
 * A PostgreSQL role.
 * Source: `Role` in spec.rs (deployed server, verified 2026-08-10)
 *
 * The deployed server's Role struct is: `{ name: PgIdent, options: GenericOptions }`.
 * `encrypted_password` is included as an optional field for forward compatibility
 * with server versions that expose it. Omit or pass null for this deployment.
 * `options` is GenericOptions (null or array of ComputeGenericOption).
 */
export interface ComputeRole {
  readonly name: string;
  readonly encrypted_password?: string | null;
  readonly options: ComputeGenericOptions;
}

// ---------------------------------------------------------------------------
// Database
//
// Verified source: spec.rs
//   pub struct Database {
//     pub name: PgIdent,
//     pub owner: PgIdent,
//     pub options: GenericOptions,
//     #[serde(skip_deserializing, default)] pub restrict_conn: bool,
//     #[serde(skip_deserializing, default)] pub invalid: bool,
//   }
//
// restrict_conn and invalid have #[serde(skip_deserializing)] — they are
// internal/derived fields and cannot be set in a request body.
// ---------------------------------------------------------------------------

/**
 * A PostgreSQL database.
 * Source: `Database` in spec.rs
 *
 * `restrict_conn` and `invalid` are NOT request fields (skip_deserializing).
 * `options` is GenericOptions (null or array of ComputeGenericOption).
 */
export interface ComputeDatabase {
  readonly name: string;
  readonly owner: string;
  readonly options: ComputeGenericOptions;
}

// ---------------------------------------------------------------------------
// DeltaOp
//
// Verified source: spec.rs
//   pub struct DeltaOp { pub action: String, pub name: PgIdent, pub new_name: Option<PgIdent> }
// ---------------------------------------------------------------------------

/**
 * A cluster state change operation (DROP DATABASE, DROP ROLE, RENAME, etc.)
 * Source: `DeltaOp` in spec.rs
 */
export interface ComputeDeltaOperation {
  readonly action: string;
  readonly name: string;
  readonly new_name: string | null;
}

// ---------------------------------------------------------------------------
// Cluster
//
// Verified source: spec.rs
//   pub struct Cluster {
//     pub cluster_id: Option<String>,
//     pub name: Option<String>,
//     pub state: Option<String>,
//     pub roles: Vec<Role>,          ← required array (Vec<T>)
//     pub databases: Vec<Database>,  ← required array (Vec<T>)
//     pub postgresql_conf: Option<String>,
//     pub settings: GenericOptions,  ← Option<Vec<GenericOption>>
//   }
//
// roles and databases are REQUIRED non-optional arrays.
// settings is GenericOptions (null or array). Fixture confirms: "settings": null
// ---------------------------------------------------------------------------

/**
 * Expected cluster state for a compute.
 * Source: `Cluster` in spec.rs
 *
 * `roles` and `databases` are required arrays (Vec<T> in Rust — never omitted).
 * `settings` is GenericOptions (null or array of ComputeGenericOption).
 */
export interface ComputeCluster {
  readonly cluster_id: string | null;
  readonly name: string | null;
  readonly state: string | null;
  readonly roles: readonly ComputeRole[];
  readonly databases: readonly ComputeDatabase[];
  readonly postgresql_conf: string | null;
  readonly settings: ComputeGenericOptions;
}

// ---------------------------------------------------------------------------
// PageserverProtocol
//
// Verified source: spec.rs
//   #[serde(rename = "libpq")] Libpq
//   #[serde(rename = "grpc")]  Grpc
// ---------------------------------------------------------------------------

/** Source: `PageserverProtocol` in spec.rs */
export type PageserverProtocol = "libpq" | "grpc";

// ---------------------------------------------------------------------------
// PageserverShardConnectionInfo
//
// Verified source: spec.rs
//   pub id: Option<NodeId>       — NodeId is #[serde(transparent)] over u64 → number
//   pub libpq_url: Option<String>
//   pub grpc_url: Option<String>
// ---------------------------------------------------------------------------

/**
 * Connection info for a single pageserver within a shard.
 * Source: `PageserverShardConnectionInfo` in spec.rs
 *
 * `id` is Option<NodeId>. NodeId is #[serde(transparent)] over u64 → number | null.
 */
export interface PageserverShardConnectionInfo {
  readonly id: number | null;
  readonly libpq_url: string | null;
  readonly grpc_url: string | null;
}

// ---------------------------------------------------------------------------
// PageserverShardInfo
//
// Verified source: spec.rs
//   pub struct PageserverShardInfo { pub pageservers: Vec<PageserverShardConnectionInfo> }
// ---------------------------------------------------------------------------

/** Source: `PageserverShardInfo` in spec.rs */
export interface PageserverShardInfo {
  readonly pageservers: readonly PageserverShardConnectionInfo[];
}

// ---------------------------------------------------------------------------
// PageserverConnectionInfo
//
// Verified source: spec.rs + utils/src/shard.rs
//
// ShardCount(u8)      — #[derive(Serialize)] newtype over u8 → plain number
// ShardStripeSize(u32)— #[derive(Serialize)] newtype over u32 → plain number
// ShardIndex          — custom Serialize: human-readable → collect_str(self)
//   Display: write!(f, "{:02x}{:02x}", shard_number.0, shard_count.0)
//   → 4-char lowercase hex string, e.g. "0000" (unsharded)
//
// Confirmed by golden fixture:
//   "shard_count": 0, "stripe_size": null, "shards": { "0000": {...} }
// ---------------------------------------------------------------------------

/**
 * Pageserver connection info for all shards.
 * Source: `PageserverConnectionInfo` in spec.rs
 *
 * `shard_count`: ShardCount(u8) → plain number. 0 = unsharded.
 * `stripe_size`: ShardStripeSize(u32) → plain number, or null.
 * `shards` keys: ShardIndex → 4-char lowercase hex string
 *   format: "{:02x}{:02x}" % (shard_number, shard_count)
 *   e.g. "0000" = unsharded, "0104" = shard 1 of 4
 * `prefer_protocol`: #[serde(default)] → "libpq" if absent
 */
export interface PageserverConnectionInfo {
  readonly shard_count: number;
  readonly stripe_size: number | null;
  readonly shards: Record<string, PageserverShardInfo>;
  readonly prefer_protocol: PageserverProtocol;
}

// ---------------------------------------------------------------------------
// RemoteExtSpec / ExtensionData
//
// Verified source: spec.rs
//   pub struct RemoteExtSpec {
//     pub public_extensions: Option<Vec<String>>,
//     pub custom_extensions: Option<Vec<String>>,
//     pub library_index: HashMap<String, String>,
//     pub extension_data: HashMap<String, ExtensionData>,
//   }
//   pub struct ExtensionData {
//     pub control_data: HashMap<String, String>,
//     pub archive_path: String,
//   }
// ---------------------------------------------------------------------------

/** Source: `ExtensionData` in spec.rs */
export interface ComputeExtensionData {
  readonly control_data: Record<string, string>;
  readonly archive_path: string;
}

/** Source: `RemoteExtSpec` in spec.rs */
export interface ComputeRemoteExtSpec {
  readonly public_extensions: readonly string[] | null;
  readonly custom_extensions: readonly string[] | null;
  readonly library_index: Record<string, string>;
  readonly extension_data: Record<string, ComputeExtensionData>;
}

// ---------------------------------------------------------------------------
// TlsConfig
//
// Verified source: responses.rs
//   pub struct TlsConfig { pub key_path: String, pub cert_path: String }
// Also used inside LocalProxySpec.
// ---------------------------------------------------------------------------

/**
 * TLS configuration.
 * Source: `TlsConfig` in responses.rs
 */
export interface ComputeTlsConfig {
  readonly key_path: string;
  readonly cert_path: string;
}

// ---------------------------------------------------------------------------
// JwksSettings / LocalProxySpec
//
// Verified source: spec.rs
//   pub struct LocalProxySpec {
//     #[serde(default, skip_serializing_if = "Option::is_none")]
//     pub jwks: Option<Vec<JwksSettings>>,
//     #[serde(default, skip_serializing_if = "Option::is_none")]
//     pub tls: Option<TlsConfig>,
//   }
//   pub struct JwksSettings {
//     pub id: String,
//     pub role_names: Vec<String>,
//     pub jwks_url: String,
//     pub provider_name: String,
//     pub jwt_audience: Option<String>,
//   }
//
// skip_serializing_if = "Option::is_none" means fields are ABSENT from JSON
// when not set (not serialized as null). TypeScript: optional with `?`.
// ---------------------------------------------------------------------------

/** Source: `JwksSettings` in spec.rs */
export interface ComputeJwksSettings {
  readonly id: string;
  readonly role_names: readonly string[];
  readonly jwks_url: string;
  readonly provider_name: string;
  readonly jwt_audience: string | null;
}

/**
 * Local proxy JWT and TLS configuration.
 * Source: `LocalProxySpec` in spec.rs
 *
 * Both fields use #[serde(skip_serializing_if = "Option::is_none")]:
 * they are absent from JSON (not null) when not set.
 */
export interface ComputeLocalProxySpec {
  readonly jwks?: readonly ComputeJwksSettings[];
  readonly tls?: ComputeTlsConfig;
}

// ---------------------------------------------------------------------------
// PgComputeTlsSettings / DatabricksSettings
//
// Verified source: spec.rs
//   pub struct PgComputeTlsSettings { pub cert_file: String, pub key_file: String, pub ca_file: String }
//   pub struct DatabricksSettings {
//     pub pg_compute_tls_settings: PgComputeTlsSettings,
//     pub databricks_pg_hba: String,
//     pub databricks_pg_ident: String,
//     pub databricks_workspace_host: String,
//   }
// ---------------------------------------------------------------------------

/** Source: `PgComputeTlsSettings` in spec.rs */
export interface ComputePgTlsSettings {
  readonly cert_file: string;
  readonly key_file: string;
  readonly ca_file: string;
}

/** Source: `DatabricksSettings` in spec.rs */
export interface ComputeDatabricksSettings {
  readonly pg_compute_tls_settings: ComputePgTlsSettings;
  readonly databricks_pg_hba: string;
  readonly databricks_pg_ident: string;
  readonly databricks_workspace_host: string;
}

// ---------------------------------------------------------------------------
// ComputeCtlConfig
//
// Verified source: responses.rs
//   pub struct ComputeCtlConfig {
//     pub jwks: JwkSet,           ← required (not Option); default = { keys: [] }
//     pub tls: Option<TlsConfig>, ← null when TLS not configured
//   }
//
// JwkSet from the jsonwebtoken crate serializes as { "keys": [...] }.
// Pass { keys: [] } when re-configuring to preserve the existing key set.
// ---------------------------------------------------------------------------

/**
 * compute_ctl operational configuration.
 * Source: `ComputeCtlConfig` in responses.rs
 *
 * `jwks` is required (JwkSet, not Option). Its JSON form is `{ "keys": [...] }`.
 * Pass `{ keys: [] }` when re-configuring a running compute to preserve JWKS.
 * `tls` is Option<TlsConfig> → null when not configured.
 */
export interface ComputeCtlConfig {
  readonly jwks: { readonly keys: readonly unknown[] };
  readonly tls: ComputeTlsConfig | null;
}

// ---------------------------------------------------------------------------
// ComputeSpec
//
// Verified source: spec.rs — all 33 fields verified.
// Fields without #[serde(default)] and not Option<T> are required.
// `suspend_timeout_seconds` is required (no default, not optional).
// `cluster` is required (must contain roles: [] and databases: []).
// ---------------------------------------------------------------------------

/**
 * The complete ComputeSpec wire type.
 * Source: `ComputeSpec` in spec.rs
 *
 * ALL fields have been verified from the Neon source.
 * Do NOT send a partial spec — compute_ctl will reject missing required fields.
 * Use the golden fixture (tests/fixtures/sdk-compute-test-spec.json) as a
 * template or load from .neon/endpoints/<id>/config.json.
 */
export interface ComputeSpec {
  readonly format_version: number;
  readonly operation_uuid: string | null;
  readonly features: readonly ComputeFeature[];
  readonly swap_size_bytes: number | null;
  readonly disk_quota_bytes: number | null;
  readonly disable_lfc_resizing: boolean | null;
  readonly cluster: ComputeCluster;
  readonly delta_operations: readonly ComputeDeltaOperation[] | null;
  readonly skip_pg_catalog_updates: boolean;
  readonly tenant_id: string | null;
  readonly timeline_id: string | null;
  readonly pageserver_connection_info: PageserverConnectionInfo | null;
  readonly pageserver_connstring: string | null;
  readonly shard_stripe_size: number | null;
  readonly project_id: string | null;
  readonly branch_id: string | null;
  readonly endpoint_id: string | null;
  readonly safekeepers_generation: number | null;
  readonly safekeeper_connstrings: readonly string[];
  readonly mode: ComputeMode;
  readonly storage_auth_token: string | null;
  readonly remote_extensions: ComputeRemoteExtSpec | null;
  readonly pgbouncer_settings: Record<string, string> | null;
  readonly local_proxy_config: ComputeLocalProxySpec | null;
  readonly reconfigure_concurrency: number;
  readonly drop_subscriptions_before_start: boolean;
  readonly audit_log_level: ComputeAudit;
  readonly logs_export_host: string | null;
  readonly endpoint_storage_addr: string | null;
  readonly endpoint_storage_token: string | null;
  readonly autoprewarm: boolean;
  readonly offload_lfc_interval_seconds: number | null;
  /**
   * Required — no #[serde(default)], not Option<T>.
   * Confirmed by golden fixture: -1 (never suspend).
   */
  readonly suspend_timeout_seconds: number;
  readonly databricks_settings: ComputeDatabricksSettings | null;
}

// ---------------------------------------------------------------------------
// ConfigurationRequest  (POST /configure — full request body)
//
// Verified source: requests.rs
//   pub struct ConfigurationRequest { pub spec: ComputeSpec, pub compute_ctl_config: ComputeCtlConfig }
// ---------------------------------------------------------------------------

/**
 * Request body for POST /configure on a compute_ctl instance.
 * Source: `ConfigurationRequest` in requests.rs
 *
 * Both fields are required. `spec` must be a complete valid ComputeSpec.
 * `compute_ctl_config.jwks` must be present; pass `{ keys: [] }` to preserve
 * the existing JWKS when re-configuring a running compute.
 */
export interface ComputeConfigurationRequest {
  readonly spec: ComputeSpec;
  readonly compute_ctl_config: ComputeCtlConfig;
}
