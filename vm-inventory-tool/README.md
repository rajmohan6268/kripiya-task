# VM Inventory Management Tool — Technical Evaluation Submission

A multi-platform VM inventory collector and reconciliation prototype that pulls VM data from **AWS, Azure, GCP, Proxmox VE, and VMware vSphere**, normalizes it into a canonical schema, and syncs it idempotently into **NetBox** as the single source of truth—with scheduled collection, drift detection, soft decommissioning, and orphan/governance reporting.

---

## Submission Deliverables

| Deliverable                         | Location                                                                               |
| :---------------------------------- | :------------------------------------------------------------------------------------- |
| **Source Code & Tests**             | `src/`, `test/`, `scripts/`                                                            |
| **Architecture Diagram & Design**   | [docs/architecture.md](docs/architecture.md) (also embedded below)                     |
| **Deployment & Setup Instructions** | This [README.md](README.md) & [docs/live-sandbox-setup.md](docs/live-sandbox-setup.md) |
| **Demo Walkthrough**                | [docs/demo.md](docs/demo.md)                                                           |

---

## Architecture

```mermaid
flowchart LR
    subgraph Sources["Platforms (Mock or Live)"]
        AWS["AWS EC2"]
        AZ["Azure VMs"]
        GCP["GCP Compute"]
        PVE["Proxmox VE"]
        VMW["VMware vSphere"]
    end

    subgraph Service["VM Inventory Service (Node.js + TypeScript)"]
        SCH["BullMQ Repeatable Scheduler"] --> Q["Redis Queue"]
        Q --> WRK["Collector Worker"]
        WRK --> COL["Platform Collectors"]
        COL --> NORM["Canonical Normalizer + SHA-256"]
        NORM --> PG[("PostgreSQL\n(sync_runs, vm_snapshots,\ndrift_orphan_reports)")]
        NORM --> SYNC["Idempotent SyncEngine"]
        SYNC --> DRIFT["Drift & Orphan Detector"]
        DRIFT --> PG
        API["Fastify REST API (:3100)"] --> SYNC
        API --> PG
    end

    Sources --> COL
    SYNC <-->|"REST API"| NB["NetBox v4.1 (:8000)\n(Single Source of Truth)"]
```

### Key Capabilities Implemented

- **5 Pluggable Collectors:** AWS, Azure, GCP, Proxmox VE, and VMware vSphere (`src/collectors/`), each supporting `mock` (deterministic fixtures) and `live` (real SDK/REST API) modes through the same normalization pipeline.
- **Canonical Normalization & Checksum:** Normalizes `externalId`, `provider`, `hostname`, `ips`, `os`, `cpuCores`, `ramMb`, `diskGb`, `tags`, `owner`, `powerState`, and `clusterRegion`, plus a deterministic SHA-256 `checksum` (`src/domain/normalized-vm.ts`).
- **Idempotent NetBox Sync:** Matches VMs by `(provider, external_id)` custom fields, skips unchanged records, patches changed records, and soft-decommissions missing VMs (`status: decommissioning`, `orphaned` tag).
- **Drift & Governance Reporting:** Detects out-of-band NetBox edits (`drift`), disappeared VMs (`orphan`), and VMs missing owner metadata (`missing_owner`).
- **Scheduled & On-Demand Jobs:** BullMQ + Redis repeatable jobs per provider (`src/jobs/queue.ts`) and Fastify REST API (`src/api/routes.ts`).

---

## Reviewer Step-by-Step Setup & Evaluation

### Prerequisites

- **Node.js** `>= 20` (tested on `v22`)
- **Docker** & **Docker Compose**

### 1. Install Dependencies & Run Automated Tests

```bash
npm install
npm run lint
npm test
```

Expected: TypeScript typecheck passes cleanly and all unit/integration tests pass (`2` test files, `3` tests covering multi-platform normalization, idempotency, drift detection, and decommissioning).

### 2. Start NetBox, PostgreSQL, Redis & the Inventory Service

```bash
cp .env.example .env
docker compose up -d --build
```

Wait for `netbox` to finish first-boot initialization (~60–90 seconds) and show `healthy`:

```bash
docker compose ps
```

> **Ports:** NetBox UI runs on `http://localhost:8000` (`admin` / `admin`), and the Inventory API runs on `http://localhost:3100` (override via `APP_PORT`).

### 3. Bootstrap NetBox Schema

Seeds NetBox custom fields (`external_id`, `provider`, `owner`, `source_checksum`, `last_synced_at`), tags (`managed-by-inventory-sync`, `orphaned`, `drifted`), and provider cluster types:

```bash
npm run bootstrap
```

### 4. Run the Automated Demo Scenario

```bash
npm run demo
```

This script runs and prints results for:

1. **Initial Sync (`?scenario=baseline`):** Creates 7 VMs across AWS (2), Azure (1), GCP (1), Proxmox (2), and VMware (1) in NetBox, and flags `batch-worker-02.aws.internal` for `missing_owner`.
2. **Idempotency Check:** Re-runs the sync and confirms `created: 0, updated: 0, decommissioned: 0`, all `unchanged`.
3. **Decommission & Orphan Flow (`?scenario=decommission`):** Simulates `i-0a1b2c3d4e5f00002` disappearing from AWS; NetBox marks it `decommissioning` with the `orphaned` tag, and `/api/reports/orphans` records the finding.

### 5. Verify Drift Detection Live

1. Open NetBox at `http://localhost:8000` (`admin` / `admin`) → **Virtualization → Virtual Machines**.
2. Edit any synced VM's `vcpus` (for example, change `4` to `6`) and save.
3. Trigger a sync and check the drift report:
   ```bash
   curl -X POST http://localhost:3100/api/sync
   curl http://localhost:3100/api/reports/drift
   ```
   The response reports the exact field mismatch (`"field": "vcpus", "netboxValue": 6, "sourceValue": 4`) and reconciles NetBox back to the authoritative source value.

---

## API Reference

| Method & Path              | Description                                                              |
| :------------------------- | :----------------------------------------------------------------------- |
| `GET /health`              | Service health check                                                     |
| `POST /api/sync`           | Sync all 5 platforms (`?scenario=baseline\|decommission`, `?async=true`) |
| `POST /api/sync/:provider` | Sync a single provider (`aws`, `azure`, `gcp`, `proxmox`, `vmware`)      |
| `GET /api/vms`             | List active normalized VM snapshots in PostgreSQL                        |
| `GET /api/runs`            | List recent sync runs and per-run counts                                 |
| `GET /api/reports/drift`   | List out-of-band NetBox drift findings                                   |
| `GET /api/reports/orphans` | List decommissioned/orphaned VMs and missing-owner findings              |

---

## Connecting Live Cloud / Hypervisor Sandboxes

All 5 collectors default to `mock` mode for zero-credential local evaluation. To connect real AWS, Azure, GCP, Proxmox VE, or VMware vSphere environments, follow [docs/live-sandbox-setup.md](docs/live-sandbox-setup.md).
