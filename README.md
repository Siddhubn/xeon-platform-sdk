# Neon Platform SDK

**More Clarity at :** https://siddhubn.github.io/xeon-platform-sdk/

A strongly typed TypeScript SDK for interacting with a **self-hosted Neon Database Platform**.

The SDK wraps the Neon Storage Controller API, exposing Tenant CRUD, Timeline CRUD, and a high-level Project API — all from a single, layered entry point with full TypeScript types mirrored from the Neon Rust source.

---

## Features

- **Fully typed** — every request and response shape mirrors the Neon Rust source models (`libs/pageserver_api`)
- **Resilient HTTP** — keep-alive connections, 10 s timeouts, 3 retries with exponential backoff via `axios-retry`
- **Layered architecture** — config → HTTP client → transport client → services → `NeonSDK`
- **Dependency injection** — every layer is independently testable; no globals, no singletons beyond config
- **ESM-native** — `"type": "module"`, `NodeNext` resolution, explicit `.js` extensions
- **Integration tested** — live Neon cluster tests, zero mocks

---

## Installation

```bash
npm install neon-platform-sdk
```

Requires **Node.js ≥ 18**.

---

## Environment Variables

Copy `.env.example` to `.env` and populate all values before using the SDK.

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `STORAGE_CONTROLLER_URL` | ✅ | Base URL of the Neon Storage Controller |
| `PAGESERVER_URL` | ✅ | Base URL of the Pageserver |
| `ENDPOINT_STORAGE_URL` | ✅ | Base URL of the Endpoint Storage service |
| `POSTGRES_HOST` | ✅ | PostgreSQL host |
| `POSTGRES_PORT` | ✅ | PostgreSQL port (integer) |
| `POSTGRES_USER` | ✅ | PostgreSQL user |
| `POSTGRES_PASSWORD` | ✅ | PostgreSQL password |
| `POSTGRES_DATABASE` | ✅ | PostgreSQL database name |
| `MINIO_ENDPOINT` | ✅ | MinIO host |
| `MINIO_PORT` | ✅ | MinIO port (integer) |
| `MINIO_ACCESS_KEY` | ✅ | MinIO access key |
| `MINIO_SECRET_KEY` | ✅ | MinIO secret key |
| `MINIO_BUCKET` | ✅ | MinIO bucket name |
| `MINIO_SSL` | ✅ | `true` or `false` |

All variables are validated at startup. Missing or malformed values throw a `ConfigurationError` before any network request is made.

---

## Quick Start

```typescript
import { NeonSDK } from "neon-platform-sdk";

const sdk = new NeonSDK();

// Create a complete database environment in one call
const project = await sdk.projects.create();
console.log("Tenant  :", project.tenantId);
console.log("Timeline:", project.timelineId);

// Or work at the individual primitive level
const tenants  = await sdk.tenants.list();
const timelines = await sdk.timelines.list(tenants[0]!.tenant_id);
```

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│                    NeonSDK                      │
│           (src/index.ts)                        │
│                                                 │
│   sdk.tenants    sdk.timelines    sdk.projects  │
└──────┬────────────────┬─────────────────┬───────┘
       │                │                 │
       │      ┌─────────┘     ┌───────────┘
       ▼      ▼               ▼
┌─────────────────────────────────────────────────┐
│  TenantService  TimelineService  ProjectService │
│         (src/services/)                         │
│  Pure orchestration — no HTTP, no Axios.        │
│  ProjectService composes Tenant + Timeline.     │
└─────────────────┬───────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────┐
│         StorageControllerClient                 │
│  (src/clients/storage-controller.client.ts)     │
│  Transport only. Maps method calls to HTTP.     │
│  Error wrapping: 404→NotFoundError, etc.        │
└─────────────────┬───────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────┐
│              Axios HTTP Client                  │
│         (src/utils/http.ts)                     │
│  Keep-alive · 10s timeout · 3 retries           │
│  Exponential backoff · Shared agent pool        │
└─────────────────┬───────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────┐
│         Neon Storage Controller                 │
│  /v1/         — Virtual Pageserver surface      │
│  /control/v1/ — Administrative surface          │
└─────────────────────────────────────────────────┘
```

### SDK Layers

| Layer | File | Responsibility |
|---|---|---|
| Entry point | `src/index.ts` | Wiring only — no logic |
| Services | `src/services/*.service.ts` | Domain operations; depend only on client |
| Client | `src/clients/storage-controller.client.ts` | HTTP transport; URL construction; error wrapping |
| HTTP factory | `src/utils/http.ts` | Axios instance with retry, timeout, keep-alive |
| Config | `src/config.ts` | Env var validation at startup |
| Types | `src/types/` | Wire-format interfaces mirrored from Neon Rust |
| Errors | `src/errors/index.ts` | Typed error hierarchy |

### What is a Project?

A **Project** is the highest-level primitive in the SDK. It maps directly onto two Neon primitives:

| SDK concept | Neon primitive | Purpose |
|---|---|---|
| `projectId` / `tenantId` | Tenant | Storage unit — holds all page data for one logical database cluster |
| `timelineId` (primary) | Bootstrap Timeline | Root WAL history — equivalent to a Postgres instance / branch point |

The Project API composes Tenant and Timeline operations. No single Storage Controller endpoint backs a Project — every `sdk.projects.*` call is assembled from multiple lower-level HTTP requests.

`ProjectService` is constructed with `TenantService` and `TimelineService` injected. It does not touch HTTP directly.

### Storage Controller Endpoint Mapping

The Storage Controller exposes two HTTP surfaces on the same port:

| Prefix | Purpose | Required JWT scope |
|---|---|---|
| `/v1/` | **Virtual Pageserver** — shard-naive CRUD; proxied to shard-zero pageserver | `PageServerApi` |
| `/control/v1/` | **Administrative surface** — cluster-wide queries served by the controller itself | `Admin` or `Scrubber` |

| SDK method | HTTP method + endpoint | Surface | Notes |
|---|---|---|---|
| `sdk.tenants.list()` | `GET /control/v1/tenant` | admin | No bare `GET /v1/tenant` exists |
| `sdk.tenants.get(id)` | `GET /v1/tenant/:id` | v1 | Live pageserver state |
| `sdk.tenants.describe(id)` | `GET /control/v1/tenant/:id` | admin | Shard placements, policy, config |
| `sdk.tenants.create(r)` | `POST /v1/tenant` | v1 | Returns shard assignments |
| `sdk.tenants.delete(id)` | `DELETE /v1/tenant/:id` | v1 | Irreversible |
| `sdk.timelines.list(id)` | `GET /v1/tenant/:id/timeline` | v1 | Pageserver passthrough |
| `sdk.timelines.get(t,tl)` | `GET /control/v1/tenant/:t/timeline/:tl` | admin | Cross-shard aggregation |
| `sdk.timelines.create(t,r)` | `POST /v1/tenant/:id/timeline` | v1 | Bootstrap, Branch, or Import |
| `sdk.timelines.delete(t,tl)` | `DELETE /v1/tenant/:id/timeline/:tl` | v1 | Irreversible |
| `sdk.projects.create()` | (composes tenant + timeline calls) | — | No single endpoint |
| `sdk.projects.list()` | (fan-out: `GET /control/v1/tenant` + `GET /v1/tenant/:id/timeline` per tenant) | — | Returns `ProjectSummary[]` |
| `sdk.projects.get(id)` | (composes tenant describe + timeline list + timeline describe) | — | Returns `Project` |
| `sdk.projects.delete(id)` | (list timelines → delete each → delete tenant → verify) | — | Returns `void` |
| `sdk.projects.createBranch(r)` | `POST /v1/tenant/:id/timeline` | v1 | Branch mode (`ancestor_timeline_id` set) |
| `sdk.projects.listBranches(id)` | `GET /v1/tenant/:id/timeline` (client-side filter) | v1 | Excludes root Bootstrap Timeline |
| `sdk.projects.getBranch(id,tl)` | `GET /v1/tenant/:id/timeline` + `GET /control/v1/tenant/:id/timeline/:tl` | v1 + admin | Shard-zero view + cross-shard describe |
| `sdk.projects.deleteBranch(id,tl)` | `DELETE /v1/tenant/:id/timeline/:tl` | v1 | Only deletes the specified branch |
| `sdk.nodes.list()` | `GET /control/v1/node` | admin | Returns `NodeDescribeResponse[]` |
| `sdk.nodes.get(id)` | `GET /control/v1/node/:node_id` | admin | Returns `NodeDescribeResponse` |
| `sdk.nodes.register(r)` | `POST /control/v1/node` | infra | Register / re-register a pageserver |
| `sdk.nodes.configure(id,r)` | `PUT /control/v1/node/:node_id/config` | admin | Update availability / scheduling |
| `sdk.nodes.delete(id,opts)` | `PUT /control/v1/node/:node_id/delete[?force]` | admin | Start async node deletion |
| `sdk.nodes.cancelDelete(id)` | `DELETE /control/v1/node/:node_id/delete` | infra | Cancel in-progress deletion |
| `sdk.compute.getStatus(conn)` | `GET /status` | compute_ctl | Per-instance runtime status |
| `sdk.compute.configure(conn,r)` | `POST /configure` | compute_ctl | Push spec; synchronous |
| `sdk.compute.terminate(conn,m?)` | `POST /terminate[?mode]` | compute_ctl (Admin JWT) | Terminate compute |

---

## Error Hierarchy

All SDK errors extend `SdkError`, which extends `Error`. Callers can catch at any level:

```
Error
└── SdkError                  — base for all SDK errors
    ├── ConfigurationError    — missing/invalid env var (thrown at startup)
    └── ApiError              — HTTP error after retries exhausted
        ├── NotFoundError     — HTTP 404
        └── UnauthorizedError — HTTP 401/403
```

```typescript
import { NeonSDK, SdkError, ApiError, NotFoundError, ConfigurationError } from "neon-platform-sdk";

try {
  const tenant = await sdk.tenants.get("abc123...");
} catch (err) {
  if (err instanceof NotFoundError) {
    // HTTP 404 — resource does not exist
    console.error("Not found:", err.message);
  } else if (err instanceof ApiError) {
    // Other HTTP error (statusCode may be undefined if request never reached server)
    console.error(`HTTP ${err.statusCode ?? "unknown"}:`, err.message);
  } else if (err instanceof ConfigurationError) {
    // Bad startup configuration — check .env
    console.error("Config error:", err.message);
  } else {
    throw err; // re-throw unknown errors
  }
}
```

> **Note on timeline get errors:** `sdk.timelines.get()` may throw an `ApiError` with `statusCode: 503` when the timeline does not exist. This is intentional Storage Controller behaviour — it converts the pageserver 404 into a 503 `ResourceUnavailable` to signal that callers should retry. Test for `err instanceof ApiError` and check `[503, 404].includes(err.statusCode)` when handling missing timelines.

---

## API Reference

### Projects

A **Project** is the fundamental "database" primitive: one **Tenant** (storage) paired with one **Bootstrap Timeline** (the root Postgres branch). The Project API is the primary abstraction exposed by the SDK. Internally, it maps to:

- `projectId` = `tenantId` — every project is backed by exactly one tenant
- The *primary timeline* is the first timeline returned by `sdk.timelines.list()` — for newly created projects this is always the Bootstrap timeline

#### Create

```typescript
const sdk = new NeonSDK();

// Create a complete database environment — Tenant + Bootstrap Timeline
// Handles activation polling and cleanup on failure automatically
const project = await sdk.projects.create();

// project.tenantId   — 32-char hex TenantId
// project.timelineId — 32-char hex TimelineId
// project.tenant     — TenantInfo (live pageserver state, state.slug === "Active")
// project.timeline   — TimelineCreateResponseStorcon (flattened TimelineInfo)

console.log(project.tenantId);
console.log(project.timelineId);
if ("slug" in project.tenant.state) {
  console.log(project.tenant.state.slug); // "Active"
}

// Specify Postgres major version (default: 16)
const project17 = await sdk.projects.create(17);
```

#### List

```typescript
// List all projects as ProjectSummary[]
// Internally: GET /control/v1/tenant + concurrent timeline probes per tenant
// Tolerant: one broken tenant does not fail the entire request
const projects = await sdk.projects.list();

for (const p of projects) {
  // p.projectId      — 32-char hex (same as p.tenantId)
  // p.tenantId       — same as projectId
  // p.timelineId     — primary timeline ID, or null if the project has no timelines
  // p.pgVersion      — Postgres major version from primary timeline, or null
  // p.timelineCount  — total number of timelines
  // p.policy         — placement policy: "Detached" | "Secondary" | { Attached: n }
  // p.stripeSize     — shard stripe size in bytes
  // p.physicalSize   — total physical size (null — not available at list level)
  console.log(p.projectId, p.timelineId, p.timelineCount);
}
```

Projects with no timelines appear in the list with `timelineId: null`, `pgVersion: null`, and `timelineCount: 0`.

#### Get

```typescript
// Get full project details — returns a Project object
// Internally:
//   1. GET /control/v1/tenant/:id   — tenant description (shards, policy, config)
//   2. GET /v1/tenant/:id/timeline   — timeline list (shard-zero view)
//   3. GET /control/v1/tenant/:id/timeline/:id — cross-shard describe of primary timeline
const project = await sdk.projects.get(tenantId);

// project.projectId         — 32-char hex
// project.tenant            — TenantDescribeResponse (shards, policy, config)
// project.primaryTimelineId — ID of the primary timeline, or null
// project.primaryTimeline   — TenantTimelineDescribeResponse (cross-shard), or null
// project.timelineCount     — total number of timelines
// project.timelines         — TimelineInfo[] (all timelines, shard-zero view)

console.log(project.tenant.shards.length);      // shard count
console.log(project.primaryTimelineId);          // first timeline ID
console.log(project.primaryTimeline?.shards);    // cross-shard detail

// Projects with no timelines
if (project.primaryTimeline === null) {
  console.log("No timelines yet");
}
```

#### Delete

```typescript
// Delete a project — removes all timelines then the tenant. Irreversible.
// Workflow:
//   1. List all timelines
//   2. Delete every timeline (tolerates already-missing timelines)
//   3. Delete the tenant
//   4. Verify the tenant no longer exists
await sdk.projects.delete(tenantId);

// Verify the project is gone
await sdk.tenants.get(tenantId);           // throws NotFoundError
await sdk.tenants.describe(tenantId);      // throws NotFoundError
```

### Branches

A **Branch** is a timeline created with a non-null `ancestor_timeline_id` (i.e. `TimelineCreateRequestBranch`). Branches are managed entirely through `sdk.projects` — no new service is added. The root Bootstrap Timeline of a project is always excluded from branch operations.

> **Note on `name`:** The Neon Storage Controller has no name field on timelines. `name` is optional metadata accepted at creation time and returned in the result for the benefit of dashboards and tooling. Callers who need the name to persist across SDK invocations must store it externally.

#### createBranch

```typescript
const sdk = new NeonSDK();

// Create a branch from the project's root timeline (tip / HEAD)
const branch = await sdk.projects.createBranch({
  projectId: "abc123...",
  ancestorTimelineId: "def456...",        // the timeline to branch from
});

// branch.projectId          — same project ID
// branch.branchTimelineId   — new 32-char hex ID
// branch.ancestorTimelineId — the ancestor (parent) timeline
// branch.ancestorLsn        — branch point LSN (null = created at HEAD)
// branch.pgVersion          — inherited from ancestor
// branch.name               — undefined (not provided)
// branch.timeline           — TimelineCreateResponseStorcon

// Branch at a specific LSN
const pointInTime = await sdk.projects.createBranch({
  projectId: "abc123...",
  ancestorTimelineId: "def456...",
  ancestorLsn: "0/1579D58",              // branch at this WAL position
});

// Branch with an optional name (stored client-side only)
const named = await sdk.projects.createBranch({
  projectId: "abc123...",
  ancestorTimelineId: "def456...",
  name: "feature/my-experiment",
});
console.log(named.name); // "feature/my-experiment"
```

#### listBranches

```typescript
// List all branch timelines for a project — root Bootstrap Timeline excluded
// Internally: GET /v1/tenant/:id/timeline, then filters ancestor_timeline_id !== null
const branches = await sdk.projects.listBranches("abc123...");

for (const b of branches) {
  // b.projectId           — project ID
  // b.branchTimelineId    — this branch's timeline ID
  // b.ancestorTimelineId  — parent timeline ID
  // b.ancestorLsn         — branch point LSN (null = created at HEAD)
  // b.pgVersion           — Postgres major version
  // b.state               — TimelineState
  // b.lastRecordLsn       — latest WAL record LSN
  console.log(b.branchTimelineId, b.ancestorTimelineId);
}

// Returns [] for a project with no branches (only the root timeline exists)
```

#### getBranch

```typescript
// Get full details for a single branch timeline
// Internally:
//   1. GET /v1/tenant/:id/timeline            (list + find by ID)
//   2. GET /control/v1/tenant/:id/timeline/:tl (cross-shard describe)
const branch = await sdk.projects.getBranch("abc123...", "ghi789...");

// branch.projectId          — project ID
// branch.branchTimelineId   — this branch's timeline ID
// branch.ancestorTimelineId — parent timeline ID
// branch.ancestorLsn        — branch point LSN
// branch.pgVersion          — Postgres major version
// branch.timeline           — TimelineInfo (shard-zero view)
// branch.detail             — TenantTimelineDescribeResponse (cross-shard)

console.log(branch.detail.shards.length);  // shards across the cluster

// Throws NotFoundError if the timeline doesn't exist OR is the root timeline
```

#### deleteBranch

```typescript
// Delete a single branch timeline. Irreversible.
// Only the specified branch is removed — the project, root timeline, and all
// other branches are completely untouched.
await sdk.projects.deleteBranch("abc123...", "ghi789...");

// Throws if the timeline is the root Bootstrap Timeline:
//   Error: Cannot delete branch timeline ...: this is the project's root Bootstrap Timeline.
//          Use sdk.projects.delete(projectId) to delete the entire project.

// Throws NotFoundError if the branch doesn't exist.
```

### Tenants

```typescript
const sdk = new NeonSDK();

// List all tenants — returns TenantDescribeResponse[]
// Uses GET /control/v1/tenant (admin surface, not /v1/)
const tenants = await sdk.tenants.list();

// Paginated listing
const page1 = await sdk.tenants.list({ limit: 10 });
const page2 = await sdk.tenants.list({ limit: 10, startAfter: page1.at(-1)!.tenant_id });

// Get live pageserver state — returns TenantInfo
// Uses GET /v1/tenant/:id (pageserver passthrough)
const tenant = await sdk.tenants.get(tenantId);
if ("slug" in tenant.state) {
  console.log(tenant.state.slug); // "Active" | "Attaching" | "Activating" | "Stopping"
}

// Full admin description — returns TenantDescribeResponse
// Uses GET /control/v1/tenant/:id (includes shard placements, policy, config)
const detail = await sdk.tenants.describe(tenantId);
console.log(detail.shards.length);           // number of shards
console.log(JSON.stringify(detail.policy));  // e.g. '{"Attached":1}'

// Create a tenant — returns TenantCreateResponse
// Uses POST /v1/tenant
const result = await sdk.tenants.create({
  new_tenant_id: "639e4e2bd77f989c07e29e9c6846badd",
  placement_policy: { Attached: 1 },
});
console.log(result.shards); // shard placement assignments

// Delete a tenant (irreversible — removes all timelines and data)
// Uses DELETE /v1/tenant/:id
await sdk.tenants.delete(tenantId);
```

### Timelines

```typescript
const sdk = new NeonSDK();

// List timelines — returns TimelineInfo[]
// Uses GET /v1/tenant/:id/timeline (pageserver passthrough via wildcard route)
// The Storage Controller has no native timeline list endpoint.
const timelines = await sdk.timelines.list(tenantId);

// Cross-shard timeline description — returns TenantTimelineDescribeResponse
// Uses GET /control/v1/tenant/:id/timeline/:id
// Queries every shard's attached pageserver in parallel.
// Response: { shards: TimelineInfo[], image_consistent_lsn?: Lsn }
const tl = await sdk.timelines.get(tenantId, timelineId);
console.log(tl.shards.length);

// Create a Bootstrap timeline (new empty database root)
const created = await sdk.timelines.create(tenantId, {
  new_timeline_id: "de38c8e869e3200fab3394e0e4e8b679",
  pg_version: 16,
});

// Create a Branch timeline from an existing one
const branch = await sdk.timelines.create(tenantId, {
  new_timeline_id: "ff3b4c2d1a8e6f905c3d7b1e2a4f8c9d",
  ancestor_timeline_id: "de38c8e869e3200fab3394e0e4e8b679",
  // ancestor_start_lsn: "0/15F0000", // optional branch point
});

// Delete a timeline (irreversible)
await sdk.timelines.delete(tenantId, timelineId);
```

### Nodes

A **Node** is a pageserver instance registered with the Storage Controller. The Node API surfaces cluster topology information and provides administrative control over node availability, scheduling, and lifecycle.

#### Node Architecture

Nodes are the physical storage units of a Neon cluster. Each node runs a `pageserver` binary that stores tenant shard data. The Storage Controller maintains a registry of all nodes and orchestrates shard placement across them.

```
NeonSDK
  └── sdk.nodes                    ← NodeService
        ↓
  StorageControllerClient
        ↓
  GET/POST/PUT/DELETE /control/v1/node/*
        ↓
  Storage Controller (storage_controller/)
        ├── In-memory node registry
        ├── Scheduler (shard placement)
        └── Background task runner (drain, fill, delete)
```

All node endpoints are on the `/control/v1/` administrative surface. The Virtual Pageserver surface (`/v1/`) has no node endpoints.

**Pagination:** `GET /control/v1/node` returns all nodes in a single response sorted by ID. No pagination parameters are supported — the Storage Controller `handle_node_list` returns the complete set.

#### Node Lifecycle

A node transitions through these states during its lifetime:

```
[not registered]
      │
      │  register()   POST /control/v1/node
      ▼
  scheduling: Active, availability: WarmingUp
      │
      │  (heartbeat succeeds)
      ▼
  scheduling: Active, availability: Active
      │
      ├── configure(scheduling: Pause)      ← stop new placements
      ├── drain()    → scheduling: Draining ← migrate primaries away
      │     └── cancelDrain() → Active
      ├── fill()     → scheduling: Filling  ← accept shard migrations
      │     └── cancelFill()  → Active
      │
      │  delete()   PUT /control/v1/node/:id/delete
      ▼
  scheduling: Deleting  ← background task running
      │
      │  (all shards migrated, tombstone written)
      ▼
  [removed from registry — get() throws NotFoundError]
```

**`scheduling`** controls the Storage Controller's placement decisions.
**`availability`** reflects the heartbeat state of the node.

#### list / get

```typescript
const sdk = new NeonSDK();

// List all pageserver nodes — returns NodeDescribeResponse[]
// Uses GET /control/v1/node (admin surface)
// All nodes are returned regardless of availability state, sorted by ID.
// Pagination is NOT supported — the endpoint always returns the complete list.
const nodes = await sdk.nodes.list();

for (const n of nodes) {
  // n.id                    — numeric node identifier
  // n.availability          — "Active" | "WarmingUp" | "Offline"
  // n.scheduling            — "Active" | "Filling" | "Pause" | "Draining" | "Deleting"
  // n.listen_http_addr      — hostname/IP for the pageserver HTTP API
  // n.listen_http_port      — port for the pageserver HTTP API
  // n.listen_pg_addr        — hostname/IP for the PostgreSQL protocol port
  // n.listen_pg_port        — port for the PostgreSQL protocol
  // n.listen_grpc_addr      — hostname/IP for the gRPC port
  // n.listen_grpc_port      — port for the gRPC protocol
  // n.primary_shard_count   — number of primary (attached) shards on this node
  // n.secondary_shard_count — number of secondary (warming) shards on this node
  // n.availability_zone_id  — AZ identifier, empty string when not configured
  console.log(n.id, n.availability, n.scheduling);
}

// Filter to only active nodes
const activeNodes = nodes.filter((n) => n.availability === "Active");

// Get a single node by ID — returns NodeDescribeResponse
// Uses GET /control/v1/node/:node_id (admin surface)
// Throws NotFoundError (HTTP 404) if the node does not exist.
const node = await sdk.nodes.get(1);
console.log(`Node ${node.id}: ${node.availability} / ${node.scheduling}`);
```

#### register

```typescript
// Register a new pageserver node — POST /control/v1/node (Infra scope)
// Typically called by the pageserver on startup to announce its addresses.
// Re-registering an existing node is safe (updates addresses in place).
// Returns void on success.
await sdk.nodes.register({
  node_id:              1,
  listen_http_addr:     "pageserver-1",
  listen_http_port:     9898,
  listen_pg_addr:       "pageserver-1",
  listen_pg_port:       64000,
  availability_zone_id: "us-east-1a",    // empty string if not using AZ-awareness
  // optional fields:
  // listen_grpc_addr:  "pageserver-1",
  // listen_grpc_port:  50051,
  // listen_https_port: 9899,
  // node_ip_addr:      "10.0.1.5",      // for Hadron DNS update
});
```

#### configure

```typescript
// Update a node's availability and/or scheduling policy.
// Uses PUT /control/v1/node/:node_id/config (Admin scope).
// Both fields are optional — omit any field whose current value should be preserved.
// The node_id in the body must match the first argument.
// Returns void on success.

// Pause scheduling (no new primaries placed here) before draining
await sdk.nodes.configure(1, {
  node_id:    1,
  scheduling: "Pause",
});

// Mark offline explicitly
await sdk.nodes.configure(1, {
  node_id:      1,
  availability: "Offline",
});

// Set both at once
await sdk.nodes.configure(1, {
  node_id:      1,
  availability: "Active",
  scheduling:   "Active",
});
```

> **NodeAvailabilityWrapper vs NodeAvailability:** The wire type for `availability` in request bodies and describe responses is `NodeAvailabilityWrapper` (`"Active" | "WarmingUp" | "Offline"`). The older `NodeAvailability` type alias is kept for backwards compatibility but new code should use `NodeAvailabilityWrapper`.

#### Node Deletion

Node deletion is **asynchronous**. `sdk.nodes.delete()` starts a background task on the Storage Controller and returns immediately — it does not wait for the node to be removed.

**Workflow inside the Storage Controller after `delete()` returns:**
1. Node scheduling transitions to `"Deleting"` (set synchronously before HTTP 200 is returned)
2. All shard primaries are migrated to other nodes
3. A tombstone is written to the database
4. The node is removed from the in-memory registry

```typescript
const sdk = new NeonSDK();

// Start asynchronous deletion — returns as soon as the task is accepted.
// Does NOT wait for the node to be gone.
await sdk.nodes.delete(1);

// With force=true: skip waiting for live-migration reconcilers to complete.
// Use when the node is unreachable and normal graceful drain cannot proceed.
await sdk.nodes.delete(1, { force: true });

// Poll manually until the node disappears:
import { NotFoundError } from "neon-platform-sdk";

async function waitUntilGone(nodeId: number, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      await sdk.nodes.get(nodeId);
    } catch (err) {
      if (err instanceof NotFoundError) return; // ← deletion confirmed
      throw err;
    }
    if (Date.now() >= deadline) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 1_000));
  }
}

await sdk.nodes.delete(1);
await waitUntilGone(1);
// Or use waitForNodeDeletion() from playground/shared/node-helper.ts in scripts/tests
```

```typescript
// Cancel an in-progress deletion.
// Throws ApiError (412 PreconditionFailed) if no deletion is running.
await sdk.nodes.cancelDelete(1);

// After cancel, verify scheduling was restored:
const node = await sdk.nodes.get(1);
console.log(node.scheduling); // "Active" or "Pause"
```

> **`NodeSchedulingPolicy` — `"Deleting"` variant:** The `Deleting` state is set internally by `start_node_delete` on the Storage Controller and cannot be set via `sdk.nodes.configure()`. Do not attempt to set it manually. When `sdk.nodes.get()` returns `scheduling: "Deleting"` it means a background deletion task is in progress. Poll until `NotFoundError` to confirm completion.

> **Preconditions enforced by the Storage Controller:**
> - Node must exist (404 NotFoundError if not)
> - No other background operation may be running (409 ApiError)
> - At least one other schedulable node must exist (412 ApiError)
> - Node scheduling must be `Active` or `Pause` (412 ApiError if `Draining`, `Filling`, or already `Deleting`)

#### Node Scheduling Helpers

Four convenience methods wrap `configure()` for the two most common scheduling transitions. They call `PUT /control/v1/node/:id/config` — no new HTTP endpoints are introduced.

```typescript
const sdk = new NeonSDK();

// Start draining — scheduling → "Draining"
// The controller stops placing new primaries here and migrates existing ones away.
await sdk.nodes.drain(1);

// Cancel drain — scheduling → "Active"
// Restores normal placement. Use to abort a drain before it completes.
await sdk.nodes.cancelDrain(1);

// Start filling — scheduling → "Filling"
// The controller actively migrates shards onto this node until target load is reached.
await sdk.nodes.fill(1);

// Cancel fill — scheduling → "Active"
// Stops active shard migration onto this node.
await sdk.nodes.cancelFill(1);
```

Each helper is exactly equivalent to the corresponding `configure()` call:

| Helper | Equivalent configure() call |
|---|---|
| `sdk.nodes.drain(id)` | `sdk.nodes.configure(id, { node_id: id, scheduling: "Draining" })` |
| `sdk.nodes.cancelDrain(id)` | `sdk.nodes.configure(id, { node_id: id, scheduling: "Active" })` |
| `sdk.nodes.fill(id)` | `sdk.nodes.configure(id, { node_id: id, scheduling: "Filling" })` |
| `sdk.nodes.cancelFill(id)` | `sdk.nodes.configure(id, { node_id: id, scheduling: "Active" })` |

---

### Compute Endpoints

> **Source verification note:** There is no Compute Endpoint CRUD API on the Neon Storage Controller. The investigation of `storage_controller/src/http.rs` and `service.rs` confirmed zero endpoint-related routes. Compute endpoint lifecycle is managed by `neon_local` (local dev, filesystem + subprocess) and the Neon Cloud Control Plane (production). Each running compute instance exposes a per-instance HTTP API via `compute_ctl`. This SDK wraps that per-instance API through `sdk.compute`.

#### What is a Compute Endpoint?

A **Compute Endpoint** is a running `compute_ctl` process that manages a PostgreSQL instance. Each endpoint is attached to exactly one Neon Tenant + Timeline (Branch). The relationship is:

```
Project (Tenant)
  └── Timeline / Branch
        └── Compute Endpoint  (compute_ctl process)
              └── PostgreSQL server
```

In a running Neon cluster, compute endpoints are created and destroyed by the Control Plane (or `neon_local` in dev). The Control Plane knows each compute's HTTP address and communicates with it via `POST /configure`.

#### Compute Endpoint Architecture

```
sdk.compute.*
  └── EndpointService
        └── ComputeCtlClient
              └── HTTP → compute_ctl external HTTP server
                          GET  /status
                          POST /configure
                          POST /terminate[?mode=...]
```

Each `sdk.compute.*` call targets a **specific running compute** identified by its `computeUrl`. There is no cluster-level list endpoint — the SDK does not know about all computes in the cluster, only the one you point it at.

#### Compute Status State Machine

```
empty
  │  POST /configure
  ▼
configuration_pending → init → running ◄──── POST /configure (reconfigure)
                                   │
                                   ├── POST /terminate?mode=fast
                                   │         ↓ termination_pending_fast
                                   │
                                   └── POST /terminate?mode=immediate
                                             ↓ termination_pending_immediate
                                                       ↓ terminated

any state  ──(error)──►  failed
```

#### getStatus

```typescript
const sdk = new NeonSDK();

// Connection to a specific compute_ctl instance
const conn = {
  computeUrl: "http://localhost:3080",   // compute_ctl external HTTP address
  authToken:  "eyJ...",                  // Bearer JWT (omit if unauthenticated)
};

// GET /status → ComputeStatusResponse
const status = await sdk.compute.getStatus(conn);

// status.status      — ComputeStatus: "running" | "empty" | "failed" | ...
// status.tenant      — tenant ID this compute is attached to (null if empty)
// status.timeline    — timeline ID this compute is attached to (null if empty)
// status.start_time  — ISO-8601 timestamp when compute_ctl started
// status.last_active — ISO-8601 timestamp of last activity (for autosuspend)
// status.error       — error message if status is "failed"

console.log(status.status);       // "running"
console.log(status.tenant);       // "abc123..."
console.log(status.timeline);     // "def456..."
```

#### configure

```typescript
// POST /configure → ComputeStatusResponse
// Synchronous — blocks until PostgreSQL reaches Running state (2–30 s typical).
// Precondition: compute must be in "empty" or "running" state.

const result = await sdk.compute.configure(conn, {
  spec: {
    format_version: 1.0,
    tenant_id:      "abc123...",
    timeline_id:    "def456...",
    endpoint_id:    "ep-my-endpoint",   // optional — used as a PostgreSQL GUC
    mode:           "Primary",          // "Primary" | "Replica" | "Static"
    cluster: {
      // Optional: postgresql.conf settings
      postgresql_conf: "max_connections=100\n",
      // Optional: override specific GUCs
      settings: { "work_mem": "64MB" },
    },
    safekeeper_connstrings: [           // required for Primary mode
      "postgresql://user@sk1:5454/tenant/timeline",
    ],
    skip_pg_catalog_updates: true,      // faster startup when waking idle compute
  },
  compute_ctl_config: {},               // retain current JWKS/TLS when reconfiguring
});

console.log(result.status);  // "running"
```

#### terminate

```typescript
// POST /terminate[?mode=fast|immediate] → TerminateResponse
// Auth: requires Admin-scoped JWT token.

// Fast (default) — waits up to 30 s; flushes WAL and returns the LSN
const result = await sdk.compute.terminate(conn);
console.log(result.lsn);  // "0/1579D58" — WAL flush LSN

// Immediate — returns immediately; no WAL flush
const fast = await sdk.compute.terminate(conn, "immediate");
console.log(fast.lsn);    // null
```

> **No list/create/delete operations:** The Storage Controller does not expose compute endpoint CRUD. `sdk.compute` only wraps the three per-instance runtime operations that `compute_ctl` exposes to the control plane. Creating a new endpoint requires either `neon_local` (local dev) or the Neon Cloud Control Plane (production). Those operations are out of scope for this SDK layer.

---

## Repository Structure

```
neon-platform-sdk/
├── src/
│   ├── index.ts                              NeonSDK entry point + re-exports
│   ├── config.ts                             Environment variable validation
│   ├── clients/
│   │   ├── storage-controller.client.ts      HTTP transport — URL construction, error wrapping
│   │   └── compute-ctl.client.ts             HTTP transport for compute_ctl per-instance API
│   ├── services/
│   │   ├── tenant.service.ts                 Tenant CRUD (list, get, describe, create, delete)
│   │   ├── timeline.service.ts               Timeline CRUD (list, get, create, delete)
│   │   ├── project.service.ts                Project = Tenant + Bootstrap Timeline; Branch management
│   │   ├── node.service.ts                   Node operations (list, get, register, configure, drain/fill helpers, delete, cancelDelete)
│   │   └── endpoint.service.ts               Compute Endpoint per-instance operations (getStatus, configure, terminate)
│   ├── types/
│   │   ├── tenant.ts                         Tenant wire-format types (mirrors Rust models)
│   │   ├── timeline.ts                       Timeline wire-format types (mirrors Rust models)
│   │   ├── node.ts                           Node wire-format types (NodeDescribeResponse, NodeSchedulingPolicy incl. Deleting, etc.)
│   │   └── endpoint.ts                       Compute Endpoint types (ComputeStatus, ComputeSpec, ConfigurationRequest, etc.)
│   ├── errors/
│   │   └── index.ts                          SdkError → ApiError → NotFoundError etc.
│   ├── utils/
│   │   └── http.ts                           Axios factory with retry + keep-alive
│   ├── interfaces/                           Future: IStorageControllerClient etc.
│   └── models/                               Future: domain model classes
├── tests/
│   ├── helpers.ts                            makeTestContext(), waitForActive(), ID generators
│   ├── tenant.test.ts                        Tenant integration tests
│   ├── timeline.test.ts                      Timeline integration tests
│   ├── project.test.ts                       Project lifecycle, list, get, delete, mixed cluster tests
│   ├── branch.test.ts                        Branch create, list, get, delete, lifecycle, safety tests
│   └── node.test.ts                          Node list, get, delete, cancelDelete, waitForNodeDeletion, lifecycle
├── playground/
│   ├── smoke.ts                              Read-only smoke test — no mutations
│   ├── test.ts                               Entry point (runs smoke.ts)
│   ├── shared/
│   │   ├── sdk.ts                            getSdk() — shared NeonSDK instance
│   │   ├── random.ts                         generateTenantId()
│   │   ├── tenant-helper.ts                  getFirstTenant, createTemporaryTenant, etc.
│   │   ├── timeline-helper.ts                getFirstTimeline, createTemporaryTimeline, etc.
│   │   ├── branch-helper.ts                  getFirstBranch, createTemporaryBranch, etc.
│   │   ├── node-helper.ts                    resolveNodeId, waitForNodeDeletion, waitForNodeDeletionWithSdk
│   │   └── compute-helper.ts                 resolveComputeConnection, waitForRunning
│   ├── tenant/
│   │   ├── list.ts                           sdk.tenants.list()
│   │   ├── get.ts                            sdk.tenants.get()
│   │   ├── describe.ts                       sdk.tenants.describe()
│   │   ├── create.ts                         sdk.tenants.create() — random ID each run
│   │   ├── delete.ts                         sdk.tenants.delete() — NEON_TENANT_ID required
│   │   └── lifecycle.ts                      create → get → describe → delete → verify 404
│   ├── timeline/
│   │   ├── list.ts                           sdk.timelines.list() — auto-discovers tenant
│   │   ├── get.ts                            sdk.timelines.get() — auto-discovers tenant+timeline
│   │   ├── create.ts                         sdk.timelines.create() — Bootstrap timeline
│   │   ├── delete.ts                         sdk.timelines.delete() — both IDs required
│   │   └── lifecycle.ts                      create → list → get → delete → verify absence
│   ├── project/
│   │   ├── create.ts                         sdk.projects.create()
│   │   ├── list.ts                           sdk.projects.list()
│   │   ├── get.ts                            sdk.projects.get() — auto-discovers project
│   │   └── delete.ts                         sdk.projects.delete() — NEON_PROJECT_ID required
│   ├── branch/
│   │   ├── create.ts                         sdk.projects.createBranch() — auto-discovers project+ancestor
│   │   ├── list.ts                           sdk.projects.listBranches() — auto-discovers project
│   │   ├── get.ts                            sdk.projects.getBranch() — auto-discovers project+branch
│   │   ├── delete.ts                         sdk.projects.deleteBranch() — NEON_PROJECT_ID + NEON_BRANCH_ID
│   │   └── lifecycle.ts                      create → list → get → delete → verify absence + root intact
│   └── node/
│       ├── list.ts                           sdk.nodes.list()
│       ├── get.ts                            sdk.nodes.get() — auto-discovers first node
│       ├── register.ts                       sdk.nodes.register() — all addresses via env vars
│       ├── configure.ts                      sdk.nodes.configure() — NEON_NODE_ID + NEON_AVAILABILITY / NEON_SCHEDULING
│       ├── drain.ts                          sdk.nodes.drain() — scheduling → Draining
│       ├── cancel-drain.ts                   sdk.nodes.cancelDrain() — scheduling → Active
│       ├── fill.ts                           sdk.nodes.fill() — scheduling → Filling
│       ├── cancel-fill.ts                    sdk.nodes.cancelFill() — scheduling → Active
│       ├── delete.ts                         sdk.nodes.delete() — start async deletion, poll until gone
│       ├── cancel-delete.ts                  sdk.nodes.cancelDelete() — cancel in-progress deletion
│       └── delete-lifecycle.ts               Full async deletion workflow: start → verify Deleting → poll → confirm gone
└── endpoint/
        ├── get.ts                            sdk.compute.getStatus() — NEON_COMPUTE_URL required
        ├── configure.ts                      sdk.compute.configure() — NEON_COMPUTE_URL + NEON_TENANT_ID + NEON_TIMELINE_ID
        ├── terminate.ts                      sdk.compute.terminate() — NEON_COMPUTE_URL + NEON_COMPUTE_TOKEN (Admin)
        └── lifecycle.ts                      Full compute lifecycle: status → configure → running → terminate
├── .env.example                              Required environment variables
├── vitest.config.ts                          Vitest configuration (integration tests)
├── tsconfig.json
└── package.json
```

---

## Playground Guide

The playground directory contains integration scripts for manual testing against a live cluster. No source editing is required — scripts discover resources automatically.

### Running scripts

```bash
# Read-only smoke test — safe to run anytime, discovers resources automatically
npx tsx playground/smoke.ts

# Tenant operations
npx tsx playground/tenant/list.ts
npx tsx playground/tenant/get.ts          # auto-discovers first tenant
npx tsx playground/tenant/describe.ts     # auto-discovers first tenant
npx tsx playground/tenant/create.ts       # random ID each run

# Delete requires an explicit ID to prevent accidental deletion
NEON_TENANT_ID=<id> npx tsx playground/tenant/delete.ts

# Lifecycle: create → get → describe → delete → verify 404
npx tsx playground/tenant/lifecycle.ts

# Timeline operations (auto-discover the first tenant that has timelines)
npx tsx playground/timeline/list.ts
npx tsx playground/timeline/get.ts
npx tsx playground/timeline/create.ts

# Timeline delete requires both IDs
NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> npx tsx playground/timeline/delete.ts

# Timeline lifecycle: create → list → get → delete → verify absence
npx tsx playground/timeline/lifecycle.ts

# Project: create tenant + timeline in one step
npx tsx playground/project/create.ts

# Project: list all projects as summaries
npx tsx playground/project/list.ts

# Project: get full details — auto-discovers first project
npx tsx playground/project/get.ts

# Get a specific project by ID
NEON_PROJECT_ID=<id> npx tsx playground/project/get.ts

# Delete requires an explicit project ID to prevent accidental deletion
NEON_PROJECT_ID=<id> npx tsx playground/project/delete.ts

# Branch operations
npx tsx playground/branch/create.ts                        # auto-discovers project + ancestor
npx tsx playground/branch/list.ts                          # auto-discovers project
npx tsx playground/branch/get.ts                           # auto-discovers project + branch

# Override project for branch operations
NEON_PROJECT_ID=<id> npx tsx playground/branch/create.ts
NEON_PROJECT_ID=<id> npx tsx playground/branch/list.ts
NEON_PROJECT_ID=<id> npx tsx playground/branch/get.ts

# Override both project and branch
NEON_PROJECT_ID=<id> NEON_BRANCH_ID=<branch-timeline-id> npx tsx playground/branch/get.ts

# Delete a specific branch (both IDs required to prevent accidental deletion)
NEON_PROJECT_ID=<id> NEON_BRANCH_ID=<branch-timeline-id> npx tsx playground/branch/delete.ts

# Branch lifecycle: create → list → get → delete → verify absence + root intact
npx tsx playground/branch/lifecycle.ts
NEON_PROJECT_ID=<id> npx tsx playground/branch/lifecycle.ts   # reuse existing project

# Node operations (read-only — no mutations)
npx tsx playground/node/list.ts                               # list all pageserver nodes
npx tsx playground/node/get.ts                                # auto-discovers first node
NEON_NODE_ID=<id> npx tsx playground/node/get.ts              # get a specific node

# Node administration
# Register a new node (all addresses required via env vars)
NEON_NODE_ID=1 NEON_HTTP_ADDR=ps1 NEON_HTTP_PORT=9898 \
  NEON_PG_ADDR=ps1 NEON_PG_PORT=64000 \
  npx tsx playground/node/register.ts

# Configure a node — at least one of NEON_AVAILABILITY or NEON_SCHEDULING required
# Auto-discovers first node if NEON_NODE_ID is omitted
NEON_NODE_ID=<id> NEON_SCHEDULING=Pause npx tsx playground/node/configure.ts
NEON_NODE_ID=<id> NEON_AVAILABILITY=Offline npx tsx playground/node/configure.ts
NEON_NODE_ID=<id> NEON_AVAILABILITY=Active NEON_SCHEDULING=Active npx tsx playground/node/configure.ts

# Node scheduling helpers (all via configure(), no new endpoints)
# Auto-discovers first node if NEON_NODE_ID is omitted
npx tsx playground/node/drain.ts                              # scheduling → Draining
npx tsx playground/node/cancel-drain.ts                       # scheduling → Active
npx tsx playground/node/fill.ts                               # scheduling → Filling
npx tsx playground/node/cancel-fill.ts                        # scheduling → Active

NEON_NODE_ID=<id> npx tsx playground/node/drain.ts
NEON_NODE_ID=<id> npx tsx playground/node/cancel-drain.ts
NEON_NODE_ID=<id> npx tsx playground/node/fill.ts
NEON_NODE_ID=<id> npx tsx playground/node/cancel-fill.ts

# Node deletion (asynchronous — starts background task, polls until node disappears)
# Requires at least 2 schedulable nodes on the cluster
NEON_NODE_ID=<id> npx tsx playground/node/delete.ts
NEON_NODE_ID=<id> NEON_FORCE_DELETE=true npx tsx playground/node/delete.ts

# Cancel an in-progress deletion
NEON_NODE_ID=<id> npx tsx playground/node/cancel-delete.ts

# Full deletion lifecycle: start → verify Deleting → poll → confirm gone
NEON_NODE_ID=<id> npx tsx playground/node/delete-lifecycle.ts
NEON_NODE_ID=<id> NEON_FORCE_DELETE=true npx tsx playground/node/delete-lifecycle.ts

# Compute Endpoint operations (connect to a specific running compute_ctl instance)
# NEON_COMPUTE_URL is required for all endpoint scripts
NEON_COMPUTE_URL=http://localhost:3080 npx tsx playground/endpoint/get.ts
NEON_COMPUTE_URL=http://localhost:3080 NEON_COMPUTE_TOKEN=<jwt> npx tsx playground/endpoint/get.ts

# Configure a compute with a new spec
NEON_COMPUTE_URL=http://localhost:3080 NEON_COMPUTE_TOKEN=<jwt> \
  NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> \
  npx tsx playground/endpoint/configure.ts

# Terminate a compute (requires Admin-scoped JWT)
NEON_COMPUTE_URL=http://localhost:3080 NEON_COMPUTE_TOKEN=<admin-jwt> \
  npx tsx playground/endpoint/terminate.ts
NEON_COMPUTE_URL=http://localhost:3080 NEON_COMPUTE_TOKEN=<admin-jwt> \
  NEON_TERMINATE_MODE=immediate npx tsx playground/endpoint/terminate.ts

# Full lifecycle: status → configure (optional) → terminate
NEON_COMPUTE_URL=http://localhost:3080 NEON_COMPUTE_TOKEN=<admin-jwt> \
  NEON_TENANT_ID=<id> NEON_TIMELINE_ID=<id> \
  npx tsx playground/endpoint/lifecycle.ts
```

### Environment variable overrides

These are optional debugging aids — no source editing needed for normal use.

| Variable | Effect |
|---|---|
| `NEON_TENANT_ID` | Skip tenant auto-discovery; use this tenant ID directly |
| `NEON_TIMELINE_ID` | Skip timeline auto-discovery; use this timeline ID (requires `NEON_TENANT_ID`) |
| `NEON_PROJECT_ID` | Skip project auto-discovery; use this project/tenant ID directly |
| `NEON_BRANCH_ID` | Skip branch auto-discovery; use this branch timeline ID (requires `NEON_PROJECT_ID`) |
| `NEON_BRANCH_NAME` | Optional name to assign when creating a branch |
| `NEON_NODE_ID` | Skip node auto-discovery; use this numeric node ID directly |
| `NEON_HTTP_ADDR` | Pageserver HTTP listen address (register only) |
| `NEON_HTTP_PORT` | Pageserver HTTP listen port (register only) |
| `NEON_PG_ADDR` | Pageserver PG listen address (register only) |
| `NEON_PG_PORT` | Pageserver PG listen port (register only) |
| `NEON_AZ` | Availability zone ID for node registration (default: empty string) |
| `NEON_GRPC_ADDR` | gRPC listen address (register, optional) |
| `NEON_GRPC_PORT` | gRPC listen port (register, optional) |
| `NEON_HTTPS_PORT` | HTTPS listen port (register, optional) |
| `NEON_NODE_IP` | Node reachable IP address for Hadron DNS update (register, optional) |
| `NEON_AVAILABILITY` | New availability state for node configure: `Active` \| `WarmingUp` \| `Offline` |
| `NEON_SCHEDULING` | New scheduling policy for node configure: `Active` \| `Filling` \| `Pause` \| `Draining` |
| `NEON_FORCE_DELETE` | Set to `true` to pass `force=true` to node deletion (skips waiting for observed locations) |
| `NEON_COMPUTE_URL` | Base URL of a specific running compute_ctl HTTP server (e.g. `http://localhost:3080`) |
| `NEON_COMPUTE_TOKEN` | Bearer JWT token for compute_ctl authentication (Admin scope required for terminate) |
| `NEON_COMPUTE_SPEC_FILE` | Path to a JSON file containing a full ComputeSpec (overrides NEON_TENANT_ID/NEON_TIMELINE_ID) |
| `NEON_TERMINATE_MODE` | Termination mode for endpoint scripts: `fast` (default) \| `immediate` |

Auto-discovery uses `getFirstTenantWithTimelines()`, which probes all tenants concurrently via `Promise.all` and returns the first one that owns at least one timeline. This correctly handles clusters where the first tenant has no timelines.

---

## Development

```bash
# Install dependencies
npm install

# Type-check (no emit)
npm run typecheck

# Build (outputs to dist/)
npm run build

# Run integration test suite (requires a live cluster via .env)
npm test

# Watch mode
npm run test:watch
```

---

## Roadmap

- [x] Tenant CRUD — `list`, `get`, `describe`, `create`, `delete`
- [x] Timeline CRUD — `list`, `get`, `create`, `delete`
- [x] Project API — `sdk.projects.create()` (Tenant + Bootstrap Timeline)
- [x] Project API — `sdk.projects.list()` (all projects as `ProjectSummary[]`)
- [x] Project API — `sdk.projects.get(id)` (full `Project` details)
- [x] Project API — `sdk.projects.delete(id)` (full teardown — timelines + tenant)
- [x] Integration test suite — tenant, timeline, project (create, list, get, delete, lifecycle, mixed cluster)
- [x] Branch API — `sdk.projects.createBranch()`, `listBranches()`, `getBranch()`, `deleteBranch()`
- [x] Branch integration tests — create, list, get, delete, lifecycle, safety (root protection, isolation)
- [x] Node API foundation — `sdk.nodes.list()`, `sdk.nodes.get(id)` (read-only; register/drain/fill/delete deferred)
- [x] Node administration — `sdk.nodes.register()`, `sdk.nodes.configure()` (drain/fill/delete deferred)
- [x] Node scheduling helpers — `sdk.nodes.drain()`, `cancelDrain()`, `fill()`, `cancelFill()` (convenience wrappers over configure)
- [x] Node deletion — `sdk.nodes.delete()`, `sdk.nodes.cancelDelete()` (async; `PUT/DELETE /control/v1/node/:id/delete`)
- [x] Compute Endpoint API — `sdk.compute.getStatus()`, `configure()`, `terminate()` (per-instance compute_ctl runtime API)
- [ ] `PageserverClient` + `PageserverService`
- [ ] `MinioClient` + object storage operations
- [ ] `PostgresClient` + database operations
- [ ] `EndpointStorageClient`
- [ ] `IStorageControllerClient` interface for full dependency inversion
- [ ] Unit test suite (mocked `StorageControllerClient`)
- [ ] OpenTelemetry tracing extension point

---

## License

MIT
