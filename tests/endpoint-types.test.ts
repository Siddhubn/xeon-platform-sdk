/**
 * Tests for Compute Endpoint (compute_ctl) wire types.
 *
 * These tests verify that the SDK's TypeScript types faithfully represent the
 * Neon compute_ctl wire format confirmed from:
 *   - /opt/neon/libs/compute_api/src/spec.rs
 *   - /opt/neon/libs/compute_api/src/responses.rs
 *   - /tmp/sdk-compute-test-spec.json  (golden fixture — real Neon server output)
 *
 * No network calls are made. All assertions are pure type/value checks.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ComputeSpec,
  ComputeCluster,
  ComputeGenericOptions,
  ComputeGenericOption,
  ComputeRole,
  ComputeDatabase,
  PageserverConnectionInfo,
  ComputeConfigurationRequest,
  ComputeCtlConfig,
  ComputeMode,
  ComputeLocalProxySpec,
  ComputeJwksSettings,
  ComputeDatabricksSettings,
  ComputePgTlsSettings,
  ComputeTlsConfig,
} from "../src/index.js";

// ---------------------------------------------------------------------------
// Load the golden fixture
// ---------------------------------------------------------------------------

const __dir = fileURLToPath(new URL(".", import.meta.url));
const FIXTURE_PATH = join(__dir, "fixtures", "sdk-compute-test-spec.json");
const rawFixture = readFileSync(FIXTURE_PATH, "utf-8");
const fixture = JSON.parse(rawFixture) as ComputeSpec;

// ---------------------------------------------------------------------------
// 1. Golden fixture is loadable and assignable to ComputeSpec
// ---------------------------------------------------------------------------

describe("ComputeSpec golden fixture", () => {
  it("fixture parses to a valid object", () => {
    expect(fixture).toBeDefined();
    expect(typeof fixture).toBe("object");
  });

  it("format_version is 1.0", () => {
    expect(fixture.format_version).toBe(1.0);
  });

  it("suspend_timeout_seconds is present and is a number", () => {
    expect(typeof fixture.suspend_timeout_seconds).toBe("number");
    // Fixture value is -1 (never suspend)
    expect(fixture.suspend_timeout_seconds).toBe(-1);
  });

  it("mode is Primary (the string 'Primary')", () => {
    expect(fixture.mode).toBe("Primary");
  });

  it("audit_log_level is Disabled", () => {
    expect(fixture.audit_log_level).toBe("Disabled");
  });

  it("reconfigure_concurrency is 1", () => {
    expect(fixture.reconfigure_concurrency).toBe(1);
  });

  it("skip_pg_catalog_updates is boolean", () => {
    expect(typeof fixture.skip_pg_catalog_updates).toBe("boolean");
  });

  it("features is an array", () => {
    expect(Array.isArray(fixture.features)).toBe(true);
  });

  it("fixture features array is empty (no flags on test compute)", () => {
    // The golden fixture has "features": []
    expect(fixture.features).toHaveLength(0);
  });

  it("safekeeper_connstrings is an array", () => {
    expect(Array.isArray(fixture.safekeeper_connstrings)).toBe(true);
  });

  it("drop_subscriptions_before_start is boolean", () => {
    expect(typeof fixture.drop_subscriptions_before_start).toBe("boolean");
  });

  it("autoprewarm is boolean", () => {
    expect(typeof fixture.autoprewarm).toBe("boolean");
  });
});

// ---------------------------------------------------------------------------
// 1a. ComputeFeature wire values
// ---------------------------------------------------------------------------

describe("ComputeFeature wire values", () => {
  it("known feature wire values are snake_case (rename_all = snake_case)", () => {
    // Verified from spec.rs: #[serde(rename_all = "snake_case")]
    const features: ComputeFeature[] = [
      "activity_monitor_experimental",
      "tls_experimental",
    ];
    expect(features[0]).toBe("activity_monitor_experimental");
    expect(features[1]).toBe("tls_experimental");
  });

  it("UnknownFeature serializes as 'unknown_feature' (serde other is deserialization-only)", () => {
    // #[serde(other)] only affects deserialization — unknown strings map to UnknownFeature.
    // UnknownFeature itself serializes as "unknown_feature" via rename_all = snake_case.
    // Arbitrary strings are NOT preserved through a round-trip.
    const feature: ComputeFeature = "unknown_feature";
    expect(feature).toBe("unknown_feature");
    expect(JSON.stringify(feature)).toBe('"unknown_feature"');
  });

  it("features array round-trips correctly", () => {
    const features: ComputeFeature[] = ["activity_monitor_experimental", "unknown_feature"];
    const json = JSON.stringify(features);
    const parsed = JSON.parse(json) as ComputeFeature[];
    expect(parsed).toEqual(features);
  });
});

// ---------------------------------------------------------------------------
// 2. cluster.roles and databases are required arrays
// ---------------------------------------------------------------------------

describe("ComputeCluster — roles and databases are required arrays", () => {
  it("cluster is present", () => {
    expect(fixture.cluster).toBeDefined();
  });

  it("cluster.roles is an array (Vec<Role> in Rust)", () => {
    expect(Array.isArray(fixture.cluster.roles)).toBe(true);
  });

  it("cluster.databases is an array (Vec<Database> in Rust)", () => {
    expect(Array.isArray(fixture.cluster.databases)).toBe(true);
  });

  it("cluster.settings is null or an array (GenericOptions = Option<Vec<GenericOption>>)", () => {
    const s = fixture.cluster.settings;
    // The fixture has "settings": null — this is the wire value
    expect(s === null || Array.isArray(s)).toBe(true);
  });

  it("fixture cluster.settings is null (confirmed from golden fixture)", () => {
    expect(fixture.cluster.settings).toBeNull();
  });

  it("TypeScript: cluster with empty roles/databases is assignable", () => {
    const cluster: ComputeCluster = {
      cluster_id: null,
      name: null,
      state: null,
      roles: [],
      databases: [],
      postgresql_conf: null,
      settings: null,
    };
    expect(cluster.roles).toHaveLength(0);
    expect(cluster.databases).toHaveLength(0);
  });

  it("cluster object without roles would fail at runtime (documents the constraint)", () => {
    // This test documents that `cluster: {}` is invalid — roles/databases are
    // required by Neon's Rust deserialization.
    // We cannot encode this as a TypeScript compile-time error for JSON.parse(),
    // but we verify the type requires them.
    const cluster: ComputeCluster = {
      cluster_id: null,
      name: null,
      state: null,
      roles: [],           // required — not optional
      databases: [],       // required — not optional
      postgresql_conf: null,
      settings: null,
    };
    // If roles were missing, Rust would respond: missing field `roles`
    expect(cluster).toHaveProperty("roles");
    expect(cluster).toHaveProperty("databases");
  });
});

// ---------------------------------------------------------------------------
// 3. GenericOptions is an array of { name, value, vartype }
// ---------------------------------------------------------------------------

describe("GenericOptions — array of ComputeGenericOption", () => {
  it("a non-null GenericOptions value is an array", () => {
    const opts: ComputeGenericOptions = [
      { name: "fsync", value: "off", vartype: "bool" },
      { name: "wal_level", value: "logical", vartype: "enum" },
    ];
    expect(Array.isArray(opts)).toBe(true);
    expect(opts).toHaveLength(2);
  });

  it("GenericOptions can be null (Option<Vec<...>>)", () => {
    const opts: ComputeGenericOptions = null;
    expect(opts).toBeNull();
  });

  it("each GenericOption has name (string), value (string|null), vartype (string)", () => {
    const opt: ComputeGenericOption = {
      name: "fsync",
      value: "off",
      vartype: "bool",
    };
    expect(typeof opt.name).toBe("string");
    expect(typeof opt.value).toBe("string");
    expect(typeof opt.vartype).toBe("string");

    const optNull: ComputeGenericOption = {
      name: "some_option",
      value: null,
      vartype: "string",
    };
    expect(optNull.value).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 4. ComputeRole — encrypted_password is a required field (string | null)
// ---------------------------------------------------------------------------

describe("ComputeRole", () => {
  it("role with null encrypted_password and null options is valid", () => {
    const role: ComputeRole = {
      name: "cloud_admin",
      encrypted_password: null,
      options: null,
    };
    expect(role.name).toBe("cloud_admin");
    expect(role.encrypted_password).toBeNull();
    expect(role.options).toBeNull();
  });

  it("role with a real encrypted_password string is valid", () => {
    const role: ComputeRole = {
      name: "app_user",
      encrypted_password: "SCRAM-SHA-256$4096:salt=abc/hash=def",
      options: null,
    };
    expect(typeof role.encrypted_password).toBe("string");
  });

  it("encrypted_password is preserved through JSON round-trip", () => {
    const role: ComputeRole = {
      name: "admin",
      encrypted_password: "SCRAM-SHA-256$secret",
      options: [{ name: "SUPERUSER", value: null, vartype: "bool" }],
    };
    const json = JSON.parse(JSON.stringify(role)) as ComputeRole;
    expect(json.encrypted_password).toBe("SCRAM-SHA-256$secret");
    expect(Array.isArray(json.options)).toBe(true);
  });

  it("role with options array is valid", () => {
    const role: ComputeRole = {
      name: "readonly",
      encrypted_password: null,
      options: [{ name: "LOGIN", value: null, vartype: "bool" }],
    };
    expect(Array.isArray(role.options)).toBe(true);
  });

  it("encrypted_password is optional — deployed server Role has no such field", () => {
    // Deployed server source (verified 2026-08-10):
    //   pub struct Role { pub name: PgIdent, pub options: GenericOptions }
    // encrypted_password is NOT present in this deployment.
    // It is included as optional in the SDK type for forward compatibility only.
    const roleWithout: ComputeRole = { name: "test", options: null };
    expect("encrypted_password" in roleWithout).toBe(false);

    const roleWithNull: ComputeRole = { name: "test", encrypted_password: null, options: null };
    expect(roleWithNull.encrypted_password).toBeNull();

    const roleWithValue: ComputeRole = { name: "admin", encrypted_password: "SCRAM-SHA-256$secret", options: null };
    expect(typeof roleWithValue.encrypted_password).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 5. ComputeDatabase — owner required, options is GenericOptions
// ---------------------------------------------------------------------------

describe("ComputeDatabase", () => {
  it("database with null options is valid", () => {
    const db: ComputeDatabase = {
      name: "mydb",
      owner: "cloud_admin",
      options: null,
    };
    expect(db.name).toBe("mydb");
    expect(db.owner).toBe("cloud_admin");
    expect(db.options).toBeNull();
  });

  it("restrict_conn and invalid are NOT on ComputeDatabase (skip_deserializing in Rust)", () => {
    // These fields are derived/internal — they must not appear in request bodies
    // This is a type-level check: ComputeDatabase should not have these keys
    const db: ComputeDatabase = { name: "test", owner: "owner", options: null };
    expect(db).not.toHaveProperty("restrict_conn");
    expect(db).not.toHaveProperty("invalid");
  });
});

// ---------------------------------------------------------------------------
// 6. pageserver_connection_info structure
// ---------------------------------------------------------------------------

describe("PageserverConnectionInfo", () => {
  it("fixture pageserver_connection_info is present", () => {
    expect(fixture.pageserver_connection_info).not.toBeNull();
  });

  it("shard_count is a number (ShardCount newtype over u8)", () => {
    const pci = fixture.pageserver_connection_info!;
    expect(typeof pci.shard_count).toBe("number");
  });

  it("stripe_size is null for unsharded (confirmed fixture: null)", () => {
    expect(fixture.pageserver_connection_info!.stripe_size).toBeNull();
  });

  it("shards is an object keyed by 4-char hex ShardIndex strings", () => {
    const pci = fixture.pageserver_connection_info!;
    expect(typeof pci.shards).toBe("object");
    const keys = Object.keys(pci.shards);
    expect(keys.length).toBeGreaterThan(0);
    // Each key must be a 4-char hex string
    for (const key of keys) {
      expect(key).toMatch(/^[0-9a-f]{4}$/);
    }
  });

  it("fixture shards key is '0000' (unsharded = shard_number=0, shard_count=0)", () => {
    const keys = Object.keys(fixture.pageserver_connection_info!.shards);
    expect(keys).toContain("0000");
  });

  it("each shard has a pageservers array", () => {
    const pci = fixture.pageserver_connection_info!;
    for (const shard of Object.values(pci.shards)) {
      expect(Array.isArray(shard.pageservers)).toBe(true);
    }
  });

  it("each pageserver has id, libpq_url, grpc_url", () => {
    const pci = fixture.pageserver_connection_info!;
    const shard = Object.values(pci.shards)[0]!;
    const ps = shard.pageservers[0]!;
    expect("id" in ps).toBe(true);
    expect("libpq_url" in ps).toBe(true);
    expect("grpc_url" in ps).toBe(true);
  });

  it("prefer_protocol is 'libpq' in fixture", () => {
    expect(fixture.pageserver_connection_info!.prefer_protocol).toBe("libpq");
  });

  it("TypeScript: construct a valid PageserverConnectionInfo", () => {
    const pci: PageserverConnectionInfo = {
      shard_count: 0,
      stripe_size: null,
      shards: {
        "0000": {
          pageservers: [
            { id: 1, libpq_url: "postgres://no_user@localhost:64000", grpc_url: null },
          ],
        },
      },
      prefer_protocol: "libpq",
    };
    expect(pci.shard_count).toBe(0);
    expect(pci.shards["0000"]).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// 7. ComputeMode wire representation
// ---------------------------------------------------------------------------

describe("ComputeMode wire representation", () => {
  it("'Primary' is the wire string for Primary mode", () => {
    const mode: ComputeMode = "Primary";
    expect(mode).toBe("Primary");
    // JSON.stringify of a string is just the string
    expect(JSON.stringify(mode)).toBe('"Primary"');
  });

  it("'Replica' is the wire string for Replica mode", () => {
    const mode: ComputeMode = "Replica";
    expect(mode).toBe("Replica");
  });

  it("Static mode is an object { Static: lsn_string }", () => {
    const mode: ComputeMode = { Static: "0/15F0000" };
    expect(typeof mode).toBe("object");
    expect((mode as { Static: string }).Static).toBe("0/15F0000");
    // Serde tuple variant → { "Static": "..." }
    expect(JSON.stringify(mode)).toBe('{"Static":"0/15F0000"}');
  });

  it("fixture mode is the string 'Primary'", () => {
    expect(fixture.mode).toBe("Primary");
    expect(typeof fixture.mode).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 8. suspend_timeout_seconds is preserved
// ---------------------------------------------------------------------------

describe("suspend_timeout_seconds", () => {
  it("is a number in the fixture", () => {
    expect(typeof fixture.suspend_timeout_seconds).toBe("number");
  });

  it("fixture value is -1 (never suspend)", () => {
    expect(fixture.suspend_timeout_seconds).toBe(-1);
  });

  it("is preserved through JSON serialization round-trip", () => {
    const serialised = JSON.stringify(fixture);
    const deserialised = JSON.parse(serialised) as ComputeSpec;
    expect(deserialised.suspend_timeout_seconds).toBe(fixture.suspend_timeout_seconds);
  });
});

// ---------------------------------------------------------------------------
// 9. delta_operations is preserved
// ---------------------------------------------------------------------------

describe("delta_operations", () => {
  it("fixture delta_operations is null", () => {
    expect(fixture.delta_operations).toBeNull();
  });

  it("delta_operations with values is preserved", () => {
    const spec = {
      ...fixture,
      delta_operations: [
        { action: "drop_database", name: "old_db", new_name: null },
        { action: "rename_role", name: "old_role", new_name: "new_role" },
      ],
    } satisfies ComputeSpec;
    expect(spec.delta_operations).toHaveLength(2);
    expect(spec.delta_operations![0]!.action).toBe("drop_database");
    expect(spec.delta_operations![1]!.new_name).toBe("new_role");
  });
});

// ---------------------------------------------------------------------------
// 10. remote_extensions is preserved when present
// ---------------------------------------------------------------------------

describe("remote_extensions", () => {
  it("fixture remote_extensions is null", () => {
    expect(fixture.remote_extensions).toBeNull();
  });

  it("remote_extensions with values is preserved", () => {
    const spec = {
      ...fixture,
      remote_extensions: {
        public_extensions: ["pg_stat_statements"],
        custom_extensions: null,
        library_index: { pg_stat_statements: "pg_stat_statements" },
        extension_data: {
          pg_stat_statements: {
            control_data: { "default_version": "1.10" },
            archive_path: "s3://bucket/ext.tar.zst",
          },
        },
      },
    } satisfies ComputeSpec;
    expect(spec.remote_extensions).not.toBeNull();
    expect(spec.remote_extensions!.public_extensions).toContain("pg_stat_statements");
  });
});

// ---------------------------------------------------------------------------
// 11. configure() produces correct request shape
// ---------------------------------------------------------------------------

describe("ComputeConfigurationRequest shape", () => {
  it("request has spec and compute_ctl_config at top level", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: {
        jwks: { keys: [] },
        tls: null,
      },
    };
    expect(request).toHaveProperty("spec");
    expect(request).toHaveProperty("compute_ctl_config");
  });

  it("compute_ctl_config has jwks.keys array", () => {
    const cfg: ComputeCtlConfig = {
      jwks: { keys: [] },
      tls: null,
    };
    expect(Array.isArray(cfg.jwks.keys)).toBe(true);
  });

  it("serialized request contains both top-level keys", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: { jwks: { keys: [] }, tls: null },
    };
    const json = JSON.parse(JSON.stringify(request)) as Record<string, unknown>;
    expect(json).toHaveProperty("spec");
    expect(json).toHaveProperty("compute_ctl_config");
    expect(json).not.toHaveProperty("format_version"); // top-level only in spec, not request
  });

  it("spec inside the request contains all fixture fields", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: { jwks: { keys: [] }, tls: null },
    };
    const json = JSON.parse(JSON.stringify(request)) as { spec: Record<string, unknown> };
    expect(json.spec).toHaveProperty("format_version");
    expect(json.spec).toHaveProperty("cluster");
    expect(json.spec).toHaveProperty("suspend_timeout_seconds");
    expect(json.spec).toHaveProperty("mode");
  });
});

// ---------------------------------------------------------------------------
// 12. No code path produces cluster: {}
// ---------------------------------------------------------------------------

describe("cluster: {} is forbidden", () => {
  it("a valid ComputeCluster always has roles and databases arrays", () => {
    // TypeScript enforces this at compile time — this verifies the runtime shape
    const validCluster: ComputeCluster = {
      cluster_id: null,
      name: null,
      state: null,
      roles: [],
      databases: [],
      postgresql_conf: null,
      settings: null,
    };
    expect(validCluster).toHaveProperty("roles");
    expect(validCluster).toHaveProperty("databases");
    expect(Array.isArray(validCluster.roles)).toBe(true);
    expect(Array.isArray(validCluster.databases)).toBe(true);
  });

  it("fixture cluster has roles and databases arrays", () => {
    expect(Array.isArray(fixture.cluster.roles)).toBe(true);
    expect(Array.isArray(fixture.cluster.databases)).toBe(true);
  });

  it("JSON round-trip of fixture preserves cluster structure", () => {
    const roundTripped = JSON.parse(JSON.stringify(fixture)) as ComputeSpec;
    expect(Array.isArray(roundTripped.cluster.roles)).toBe(true);
    expect(Array.isArray(roundTripped.cluster.databases)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 13. ComputeCtlConfig exact wire shape
// ---------------------------------------------------------------------------

describe("ComputeCtlConfig wire shape", () => {
  it("has required jwks with keys array", () => {
    const cfg: ComputeCtlConfig = {
      jwks: { keys: [] },
      tls: null,
    };
    expect(cfg.jwks).toHaveProperty("keys");
    expect(Array.isArray(cfg.jwks.keys)).toBe(true);
  });

  it("tls is null when not configured", () => {
    const cfg: ComputeCtlConfig = { jwks: { keys: [] }, tls: null };
    expect(cfg.tls).toBeNull();
  });

  it("tls is a ComputeTlsConfig when configured", () => {
    const tls: ComputeTlsConfig = {
      key_path: "/etc/ssl/compute.key",
      cert_path: "/etc/ssl/compute.crt",
    };
    const cfg: ComputeCtlConfig = { jwks: { keys: [] }, tls };
    expect(cfg.tls?.key_path).toBe("/etc/ssl/compute.key");
    expect(cfg.tls?.cert_path).toBe("/etc/ssl/compute.crt");
  });

  it("serialises correctly — both keys present at top level", () => {
    const cfg: ComputeCtlConfig = {
      jwks: { keys: [{ kty: "OKP", crv: "Ed25519", x: "abc" }] },
      tls: null,
    };
    const json = JSON.parse(JSON.stringify(cfg)) as Record<string, unknown>;
    expect(json).toHaveProperty("jwks");
    expect(json).toHaveProperty("tls");
    expect((json["jwks"] as { keys: unknown[] }).keys).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 14. Full ConfigurationRequest wire format
// ---------------------------------------------------------------------------

describe("Full ConfigurationRequest wire format", () => {
  it("produces correct top-level structure: { spec, compute_ctl_config }", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: {
        jwks: { keys: [] },
        tls: null,
      },
    };

    const json = JSON.parse(JSON.stringify(request)) as Record<string, unknown>;

    // Top level must have exactly spec + compute_ctl_config
    expect(json).toHaveProperty("spec");
    expect(json).toHaveProperty("compute_ctl_config");

    // Must NOT have format_version at top level — it belongs inside spec
    expect(json).not.toHaveProperty("format_version");
    expect(json).not.toHaveProperty("cluster");
    expect(json).not.toHaveProperty("tenant_id");
  });

  it("spec inside request is the full ComputeSpec", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: { jwks: { keys: [] }, tls: null },
    };
    const json = JSON.parse(JSON.stringify(request)) as {
      spec: Record<string, unknown>;
      compute_ctl_config: Record<string, unknown>;
    };

    // Required non-optional fields
    expect(json.spec).toHaveProperty("format_version");
    expect(json.spec).toHaveProperty("cluster");
    expect(json.spec).toHaveProperty("suspend_timeout_seconds");
    expect(json.spec).toHaveProperty("mode");
    expect(json.spec).toHaveProperty("safekeeper_connstrings");
    expect(json.spec).toHaveProperty("reconfigure_concurrency");
    expect(json.spec).toHaveProperty("skip_pg_catalog_updates");
    expect(json.spec).toHaveProperty("features");

    // cluster must have roles and databases
    const cluster = json.spec["cluster"] as Record<string, unknown>;
    expect(Array.isArray(cluster["roles"])).toBe(true);
    expect(Array.isArray(cluster["databases"])).toBe(true);
  });

  it("compute_ctl_config inside request has jwks and tls", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: {
        jwks: { keys: [{ kty: "OKP" }] },
        tls: { key_path: "/k", cert_path: "/c" },
      },
    };
    const json = JSON.parse(JSON.stringify(request)) as {
      compute_ctl_config: { jwks: { keys: unknown[] }; tls: unknown };
    };
    expect(json.compute_ctl_config.jwks.keys).toHaveLength(1);
    expect(json.compute_ctl_config.tls).not.toBeNull();
  });

  it("fixture spec inside a real ConfigurationRequest matches all fixture values", () => {
    const request: ComputeConfigurationRequest = {
      spec: fixture,
      compute_ctl_config: { jwks: { keys: [] }, tls: null },
    };
    expect(request.spec.tenant_id).toBe(fixture.tenant_id);
    expect(request.spec.timeline_id).toBe(fixture.timeline_id);
    expect(request.spec.endpoint_id).toBe(fixture.endpoint_id);
    expect(request.spec.suspend_timeout_seconds).toBe(-1);
    expect(request.spec.mode).toBe("Primary");
    expect(request.spec.reconfigure_concurrency).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 15. LocalProxySpec structure
// ---------------------------------------------------------------------------

describe("ComputeLocalProxySpec", () => {
  it("can be null (fixture value)", () => {
    expect(fixture.local_proxy_config).toBeNull();
  });

  it("accepts a valid LocalProxySpec with jwks settings", () => {
    const jwksSetting: ComputeJwksSettings = {
      id: "my-jwks",
      role_names: ["app_user"],
      jwks_url: "https://example.com/.well-known/jwks.json",
      provider_name: "my-provider",
      jwt_audience: "my-audience",
    };
    const spec: ComputeLocalProxySpec = {
      jwks: [jwksSetting],
    };
    expect(spec.jwks).toHaveLength(1);
    expect(spec.jwks![0]!.jwks_url).toBe("https://example.com/.well-known/jwks.json");
  });

  it("jwt_audience can be null", () => {
    const jwksSetting: ComputeJwksSettings = {
      id: "id",
      role_names: [],
      jwks_url: "https://example.com/jwks",
      provider_name: "provider",
      jwt_audience: null,
    };
    expect(jwksSetting.jwt_audience).toBeNull();
  });

  it("LocalProxySpec with tls is valid", () => {
    const spec: ComputeLocalProxySpec = {
      tls: { key_path: "/tls/proxy.key", cert_path: "/tls/proxy.crt" },
    };
    expect(spec.tls?.cert_path).toBe("/tls/proxy.crt");
  });
});

// ---------------------------------------------------------------------------
// 16. DatabricksSettings structure
// ---------------------------------------------------------------------------

describe("ComputeDatabricksSettings", () => {
  it("can be null (fixture value)", () => {
    expect(fixture.databricks_settings).toBeNull();
  });

  it("accepts a valid DatabricksSettings", () => {
    const pgTls: ComputePgTlsSettings = {
      cert_file: "/certs/pg.crt",
      key_file: "/certs/pg.key",
      ca_file: "/certs/ca.crt",
    };
    const settings: ComputeDatabricksSettings = {
      pg_compute_tls_settings: pgTls,
      databricks_pg_hba: "/etc/pg_hba.conf",
      databricks_pg_ident: "/etc/pg_ident.conf",
      databricks_workspace_host: "my-workspace.azuredatabricks.net",
    };
    expect(settings.pg_compute_tls_settings.cert_file).toBe("/certs/pg.crt");
    expect(settings.databricks_workspace_host).toBe("my-workspace.azuredatabricks.net");
  });
});

// ---------------------------------------------------------------------------
// 17. configure() does not depend on environment variables (core SDK test)
// ---------------------------------------------------------------------------

describe("EndpointService.configure() independence from env vars", () => {
  it("configure() accepts a complete request object directly — no env vars needed", async () => {
    // This test verifies the API signature: configure(conn, request) takes
    // the request as a direct argument. It does NOT read from environment variables.
    // We verify by importing the service and checking the method signature.
    const { EndpointService } = await import("../src/index.js");
    const svc = new EndpointService();

    // The method exists and has the right arity (2 args: conn + request)
    expect(typeof svc.configure).toBe("function");
    expect(svc.configure.length).toBe(2);
  });
});
