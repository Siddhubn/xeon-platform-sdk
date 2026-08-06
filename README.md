# Neon Platform SDK

A strongly typed TypeScript SDK for interacting with a **self-hosted Neon Database Platform**.

Supports the Neon Storage Controller, Pageserver, MinIO object storage, and PostgreSQL — all from a single, layered entry point.

---

## Features

- **Fully typed** — all request and response shapes mirror the Neon Rust source models
- **Resilient HTTP** — keep-alive connections, 10 s timeouts, 3 retries with exponential backoff
- **Layered architecture** — config → HTTP client → transport clients → services → `NeonSDK`
- **Dependency injection** — every layer is independently testable
- **ESM-native** — `"type": "module"`, NodeNext resolution

---

## Installation

```bash
npm install neon-platform-sdk
```

Requires **Node.js ≥ 18**.

---

## Environment Variables

Copy `.env.example` to `.env` and populate all values before using the SDK.

| Variable | Description |
|---|---|
| `STORAGE_CONTROLLER_URL` | Base URL of the Neon Storage Controller (e.g. `http://127.0.0.1:1234`) |
| `PAGESERVER_URL` | Base URL of the Pageserver |
| `ENDPOINT_STORAGE_URL` | Base URL of the Endpoint Storage service |
| `POSTGRES_HOST` | PostgreSQL host |
| `POSTGRES_PORT` | PostgreSQL port (integer) |
| `POSTGRES_USER` | PostgreSQL user |
| `POSTGRES_PASSWORD` | PostgreSQL password |
| `POSTGRES_DATABASE` | PostgreSQL database name |
| `MINIO_ENDPOINT` | MinIO host |
| `MINIO_PORT` | MinIO port (integer) |
| `MINIO_ACCESS_KEY` | MinIO access key |
| `MINIO_SECRET_KEY` | MinIO secret key |
| `MINIO_BUCKET` | MinIO bucket name |
| `MINIO_SSL` | Whether MinIO uses TLS (`true` or `false`) |

All variables are validated at startup. Missing or malformed values throw a `ConfigurationError` before any network request is made.

---

## Quick Start

```typescript
import { NeonSDK } from "neon-platform-sdk";

const sdk = new NeonSDK();

// List all tenants  →  GET /control/v1/tenant
const tenants = await sdk.tenants.list();

// Get a single tenant (live pageserver state)  →  GET /v1/tenant/:id
const tenant = await sdk.tenants.get("639e4e2bd77f989c07e29e9c6846badd");

// List all timelines for a tenant  →  GET /v1/tenant/:id/timeline
const timelines = await sdk.timelines.list("639e4e2bd77f989c07e29e9c6846badd");

// Get a timeline (cross-shard view)  →  GET /control/v1/tenant/:id/timeline/:id
const timeline = await sdk.timelines.get(
  "639e4e2bd77f989c07e29e9c6846badd",
  "de38c8e869e3200fab3394e0e4e8b679"
);
```

---

## Architecture

```
NeonSDK  (src/index.ts)
│
├─ config  (src/config.ts)
│    Validates environment variables at startup.
│    Exports a frozen, immutable SDKConfig singleton.
│
├─ createHttpClient  (src/utils/http.ts)
│    Axios factory with keep-alive, timeout, and retry middleware.
│    One instance per upstream service base URL.
│
├─ StorageControllerClient  (src/clients/storage-controller.client.ts)
│    Thin HTTP transport. No business logic.
│    Maps method calls to HTTP requests and typed response bodies.
│
├─ TenantService  (src/services/tenant.service.ts)
│    Exposed as sdk.tenants
│    list(), get(), describe(), create(), delete()
│
└─ TimelineService  (src/services/timeline.service.ts)
     Exposed as sdk.timelines
     list(tenantId), get(tenantId, timelineId)
```

### Endpoint surface — why two prefixes

The Storage Controller exposes two HTTP surfaces on the same port:

| Prefix | Purpose | Required scope |
|---|---|---|
| `/v1/` | **Virtual Pageserver** — shard-naive CRUD, proxied to the shard-zero pageserver | `PageServerApi` |
| `/control/v1/` | **Administrative surface** — cluster-wide queries served directly by the controller | `Admin` or `Scrubber` |

This distinction is intentional and is reflected in the SDK:

| SDK method | Actual endpoint | Prefix | Why |
|---|---|---|---|
| `sdk.tenants.list()` | `GET /control/v1/tenant` | `/control/v1/` | Listing tenants is a cluster-wide admin operation. `/v1/` has no bare `GET /v1/tenant`. |
| `sdk.tenants.get(id)` | `GET /v1/tenant/:id` | `/v1/` | Single-tenant read proxied to shard-zero pageserver |
| `sdk.tenants.describe(id)` | `GET /control/v1/tenant/:id` | `/control/v1/` | Full shard/policy/config view from the controller's memory |
| `sdk.tenants.create(r)` | `POST /v1/tenant` | `/v1/` | Standard tenant creation |
| `sdk.tenants.delete(id)` | `DELETE /v1/tenant/:id` | `/v1/` | Standard tenant deletion |
| `sdk.timelines.list(id)` | `GET /v1/tenant/:id/timeline` | `/v1/` | Proxied to shard-zero pageserver (no controller timeline list exists) |
| `sdk.timelines.get(t,tl)` | `GET /control/v1/tenant/:id/timeline/:id` | `/control/v1/` | Cross-shard aggregation: queries every shard's pageserver in parallel |

### Layer responsibilities

| Layer | File(s) | Knows about |
|---|---|---|
| Config | `src/config.ts` | Environment variables only |
| HTTP | `src/utils/http.ts` | Axios, agents, retry |
| Client | `src/clients/storage-controller.client.ts` | HTTP paths, response types |
| Services | `src/services/*.service.ts` | Domain operations, client |
| Entry point | `src/index.ts` | Wiring only |

---

## API Reference

### Tenants

```typescript
const sdk = new NeonSDK();

// List all tenants — returns TenantDescribeResponse[]
// Calls GET /control/v1/tenant  (admin surface)
const tenants = await sdk.tenants.list();

// With pagination
const page = await sdk.tenants.list({ limit: 10, startAfter: "abc123..." });

// Get live pageserver state — returns TenantInfo
// Calls GET /v1/tenant/:id  (Virtual Pageserver passthrough)
const tenant = await sdk.tenants.get(tenantId);

// Full admin description — returns TenantDescribeResponse
// Calls GET /control/v1/tenant/:id
const detail = await sdk.tenants.describe(tenantId);

// Create a tenant — returns TenantCreateResponse
// Calls POST /v1/tenant
const result = await sdk.tenants.create({
  new_tenant_id: "639e4e2bd77f989c07e29e9c6846badd",
  placement_policy: { Attached: 1 },
});

// Delete a tenant (irreversible)
// Calls DELETE /v1/tenant/:id
await sdk.tenants.delete(tenantId);
```

### Timelines

```typescript
// List timelines — returns TimelineInfo[]
// Calls GET /v1/tenant/:id/timeline  (pageserver passthrough)
// The Storage Controller has no native timeline list — it proxies this request.
const timelines = await sdk.timelines.list(tenantId);

// Get cross-shard timeline description — returns TenantTimelineDescribeResponse
// Calls GET /control/v1/tenant/:id/timeline/:id
// Queries every shard's attached pageserver in parallel.
// Response: { shards: TimelineInfo[], image_consistent_lsn?: Lsn }
const timeline = await sdk.timelines.get(tenantId, timelineId);
```

### Error handling

```typescript
import { NeonSDK, ApiError, NotFoundError, ConfigurationError } from "neon-platform-sdk";

const sdk = new NeonSDK();

try {
  const tenant = await sdk.tenants.get("nonexistent-id");
} catch (err) {
  if (err instanceof NotFoundError) {
    console.error("Not found:", err.message);           // 404
  } else if (err instanceof ApiError) {
    console.error(`HTTP ${err.statusCode}:`, err.message);
  } else {
    throw err;
  }
}
```

---

## Repository Structure

```
neon-platform-sdk/
├── src/
│   ├── index.ts                              NeonSDK entry point + re-exports
│   ├── config.ts                             Environment variable validation
│   ├── clients/
│   │   └── storage-controller.client.ts      HTTP transport layer
│   ├── services/
│   │   ├── tenant.service.ts                 Tenant operations
│   │   └── timeline.service.ts               Timeline operations
│   ├── types/
│   │   ├── tenant.ts                         Tenant wire-format types
│   │   └── timeline.ts                       Timeline wire-format types
│   ├── errors/
│   │   └── index.ts                          SDK error hierarchy
│   ├── utils/
│   │   └── http.ts                           Axios factory
│   ├── interfaces/                           Future client/service contracts
│   └── models/                               Future domain model classes
├── playground/
│   ├── smoke.ts                              Read-only smoke test (all SDK methods)
│   ├── test.ts                               Entry point — runs smoke.ts
│   ├── shared/
│   │   ├── sdk.ts                            Shared NeonSDK instance (getSdk())
│   │   ├── random.ts                         generateTenantId() — crypto.randomBytes
│   │   ├── tenant-helper.ts                  getFirstTenant, getTenantOrFail,
│   │   │                                     createTemporaryTenant, cleanupTemporaryTenant
│   │   └── timeline-helper.ts                getFirstTimeline, getTimelineOrFail
│   ├── tenant/
│   │   ├── list.ts                           sdk.tenants.list()
│   │   ├── get.ts                            sdk.tenants.get()   — auto-discovers first tenant
│   │   ├── describe.ts                       sdk.tenants.describe() — admin view
│   │   ├── create.ts                         sdk.tenants.create() — random ID each run
│   │   ├── delete.ts                         sdk.tenants.delete() — NEON_TENANT_ID env var
│   │   └── lifecycle.ts                      create → get → describe → delete → verify 404
│   └── timeline/
│       ├── list.ts                           sdk.timelines.list() — auto-discovers first tenant
│       └── get.ts                            sdk.timelines.get()  — auto-discovers first timeline
├── .env.example                              Required environment variables
├── tsconfig.json
└── package.json
```

---

## Roadmap

- [x] Tenant CRUD — `list`, `get`, `describe`, `create`, `delete`
- [x] Timeline read — `list` (pageserver passthrough), `get` (cross-shard describe)
- [ ] `PageserverClient` + `PageserverService`
- [ ] `MinioClient` + object storage operations
- [ ] `PostgresClient` + database operations
- [ ] `EndpointStorageClient`
- [ ] Vitest unit test suite with injected mock clients
- [ ] `IStorageControllerClient` interface for full dependency inversion
- [ ] OpenTelemetry tracing extension point

---

## Development

```bash
# Install dependencies
npm install

# Type-check without emitting
npm run typecheck

# Build (outputs to dist/)
npm run build

# Read-only smoke test — auto-discovers tenants/timelines across the whole cluster
npx tsx playground/smoke.ts

# Individual operation scripts
npx tsx playground/tenant/list.ts
npx tsx playground/tenant/get.ts
npx tsx playground/tenant/describe.ts
npx tsx playground/tenant/create.ts

# Delete requires an explicit ID (prevents accidental deletion)
NEON_TENANT_ID=<id> npx tsx playground/tenant/delete.ts

# Lifecycle test — creates and deletes a temporary tenant
npx tsx playground/tenant/lifecycle.ts

# Timeline scripts — auto-discover the first tenant that owns timelines
npx tsx playground/timeline/list.ts
npx tsx playground/timeline/get.ts

# Override discovery with explicit IDs (useful for debugging a specific tenant/timeline)
NEON_TENANT_ID=<id> npx tsx playground/timeline/list.ts
NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> npx tsx playground/timeline/get.ts
```

### Playground environment variable overrides

These are **optional debugging aids** — no editing of source files is needed for normal use.

| Variable | Used by | Effect |
|---|---|---|
| `NEON_TENANT_ID` | `timeline/list.ts`, `timeline/get.ts`, `tenant/delete.ts` | Skip auto-discovery; use this tenant ID directly |
| `NEON_TIMELINE_ID` | `timeline/get.ts` | Skip auto-discovery; use this timeline ID (requires `NEON_TENANT_ID` to also be set) |

When neither variable is set, timeline scripts use `getFirstTenantWithTimelines()`, which probes all tenants concurrently and returns the first one that owns at least one timeline. This correctly handles clusters where the first tenant has no timelines.

---

## License

MIT
