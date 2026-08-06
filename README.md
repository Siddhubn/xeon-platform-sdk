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

// List all tenants
const tenants = await sdk.tenants.list();
console.log(tenants);

// Get a single tenant
const tenant = await sdk.tenants.get("639e4e2bd77f989c07e29e9c6846badd");
console.log(tenant.state);

// List all timelines for a tenant
const timelines = await sdk.timelines.list("639e4e2bd77f989c07e29e9c6846badd");
console.log(timelines);

// Get a single timeline
const timeline = await sdk.timelines.get(
  "639e4e2bd77f989c07e29e9c6846badd",
  "ff3b4c2d1a8e6f905c3d7b1e2a4f8c9d"
);
console.log(timeline.last_record_lsn);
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
│    Thin HTTP transport for the Storage Controller API.
│    No business logic — maps method calls to GET requests.
│
├─ TenantService  (src/services/tenant.service.ts)
│    Orchestrates tenant operations via StorageControllerClient.
│    Exposed as sdk.tenants
│
└─ TimelineService  (src/services/timeline.service.ts)
     Orchestrates timeline operations via StorageControllerClient.
     Exposed as sdk.timelines
```

### Layer responsibilities

| Layer | File(s) | Knows about |
|---|---|---|
| Config | `src/config.ts` | Environment variables only |
| HTTP | `src/utils/http.ts` | Axios, agents, retry |
| Clients | `src/clients/*.client.ts` | HTTP paths, response types |
| Services | `src/services/*.service.ts` | Domain operations, clients |
| Entry point | `src/index.ts` | Wiring only |

---

## Example Usage

### Tenants

```typescript
// All tenants
const tenants = await sdk.tenants.list();

// Single tenant
const tenant = await sdk.tenants.get(tenantId);
```

### Timelines

```typescript
// All timelines for a tenant
const timelines = await sdk.timelines.list(tenantId);

// Single timeline
const timeline = await sdk.timelines.get(tenantId, timelineId);
```

### Error handling

```typescript
import { NeonSDK, ApiError, NotFoundError } from "neon-platform-sdk";

const sdk = new NeonSDK();

try {
  const tenant = await sdk.tenants.get("nonexistent-id");
} catch (err) {
  if (err instanceof NotFoundError) {
    console.error("Tenant not found:", err.message);
  } else if (err instanceof ApiError) {
    console.error(`API error ${err.statusCode}:`, err.message);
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
│   ├── index.ts                        NeonSDK entry point + re-exports
│   ├── config.ts                       Environment variable validation
│   ├── clients/
│   │   └── storage-controller.client.ts  HTTP transport
│   ├── services/
│   │   ├── tenant.service.ts           Tenant orchestration
│   │   └── timeline.service.ts         Timeline orchestration
│   ├── types/
│   │   ├── tenant.ts                   Tenant wire-format types
│   │   └── timeline.ts                 Timeline wire-format types
│   ├── errors/
│   │   └── index.ts                    SDK error hierarchy
│   ├── utils/
│   │   └── http.ts                     Axios factory
│   ├── interfaces/                     Future client/service contracts
│   └── models/                         Future domain model classes
├── playground/
│   └── test.ts                         Manual integration smoke test
├── .env.example                        Required environment variables
├── tsconfig.json
└── package.json
```

---

## Roadmap

- [ ] `PageserverClient` + `PageserverService`
- [ ] `MinioClient` + object storage operations
- [ ] `PostgresClient` + database operations
- [ ] `EndpointStorageClient`
- [ ] Error wrapping at the client layer (HTTP 404 → `NotFoundError`)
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

# Run the playground smoke test against a live stack
npm run dev
```

---

## License

MIT
