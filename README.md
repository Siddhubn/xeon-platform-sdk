# Neon Platform SDK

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

---

## Repository Structure

```
neon-platform-sdk/
├── src/
│   ├── index.ts                              NeonSDK entry point + re-exports
│   ├── config.ts                             Environment variable validation
│   ├── clients/
│   │   └── storage-controller.client.ts      HTTP transport — URL construction, error wrapping
│   ├── services/
│   │   ├── tenant.service.ts                 Tenant CRUD (list, get, describe, create, delete)
│   │   ├── timeline.service.ts               Timeline CRUD (list, get, create, delete)
│   │   └── project.service.ts                Project = Tenant + Bootstrap Timeline; Branch management
│   ├── types/
│   │   ├── tenant.ts                         Tenant wire-format types (mirrors Rust models)
│   │   └── timeline.ts                       Timeline wire-format types (mirrors Rust models)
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
│   └── branch.test.ts                        Branch create, list, get, delete, lifecycle, safety tests
├── playground/
│   ├── smoke.ts                              Read-only smoke test — no mutations
│   ├── test.ts                               Entry point (runs smoke.ts)
│   ├── shared/
│   │   ├── sdk.ts                            getSdk() — shared NeonSDK instance
│   │   ├── random.ts                         generateTenantId()
│   │   ├── tenant-helper.ts                  getFirstTenant, createTemporaryTenant, etc.
│   │   ├── timeline-helper.ts                getFirstTimeline, createTemporaryTimeline, etc.
│   │   └── branch-helper.ts                  getFirstBranch, createTemporaryBranch, etc.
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
│   └── branch/
│       ├── create.ts                         sdk.projects.createBranch() — auto-discovers project+ancestor
│       ├── list.ts                           sdk.projects.listBranches() — auto-discovers project
│       ├── get.ts                            sdk.projects.getBranch() — auto-discovers project+branch
│       ├── delete.ts                         sdk.projects.deleteBranch() — NEON_PROJECT_ID + NEON_BRANCH_ID
│       └── lifecycle.ts                      create → list → get → delete → verify absence + root intact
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
