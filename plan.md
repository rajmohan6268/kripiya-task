# Implementation Plan: VM Inventory Management Tool (Option 1)

Prototype plan for the technical evaluation in `task`: a multi-platform VM inventory collector that normalizes VM data from AWS, Azure, GCP, Proxmox, and VMware, syncs it idempotently into **NetBox** as the single source of truth, and reports drift and orphans.

---

## 1. Recommended Tech Stack

* **Runtime / Language:** Node.js + TypeScript (NestJS or Fastify — clean modular architecture, strong typing for normalization schemas)
* **Queue & Scheduler:** Redis + BullMQ (scheduled per-platform collection jobs + retries/backoff)
* **App Database:** PostgreSQL (stores raw snapshots, normalized VM state, sync runs, drift/orphan events)
* **Source of Truth:** NetBox (official Docker container + REST/GraphQL API)
* **Platform Integrations:**
  * AWS (`@aws-sdk/client-ec2`), Azure (`@azure/arm-compute`), GCP (`@google-cloud/compute`), Proxmox VE REST API, VMware vSphere REST API
  * **Dual-mode adapters:** Each collector supports `live` mode (using real credentials from `.env`) and `mock` mode (deterministic fixture datasets with controllable mutations for local demos)
* **Packaging:** Docker Compose (single-command local startup for NetBox + Postgres + Redis + App)

---

## 2. Architecture Overview

```mermaid
flowchart LR
    subgraph Platforms["Source Platforms (Live or Mock)"]
        AWS["AWS EC2"]
        AZ["Azure VMs"]
        GCP["GCP Compute"]
        PVE["Proxmox VE"]
        VMW["VMware vSphere"]
    end

    subgraph App["VM Inventory Service"]
        SCH["Scheduler / Cron"] --> Q["Redis / BullMQ"]
        Q --> COL["Platform Collectors"]
        COL --> NORM["Normalization Engine"]
        NORM --> DB[("App PostgreSQL\n(Snapshots & History)")]
        NORM --> SYNC["Idempotent NetBox Sync"]
        SYNC --> DRIFT["Drift & Orphan Detector"]
        DRIFT --> DB
        API["REST API & CLI\n(/sync, /drift, /orphans)"] --> DB
    end

    Platforms --> COL
    SYNC <-->|"REST / GraphQL"| NB["NetBox\n(Single Source of Truth)"]
```

---

## 3. Repository Structure

```text
vm-inventory-tool/
├── docker-compose.yml          # NetBox, NetBox Postgres/Redis, App Postgres, App Redis, App
├── .env.example                # Mode toggles (live/mock), NetBox URL/token, platform creds
├── scripts/
│   ├── bootstrap-netbox.ts     # Seeds sites, clusters, roles, custom fields, API token
│   └── demo-scenario.ts        # Runs initial sync -> idempotency -> drift -> decommission demo
├── src/
│   ├── main.ts
│   ├── config/                 # Validated env config
│   ├── domain/
│   │   ├── normalized-vm.ts    # Canonical VM interface & hash function
│   │   └── collector.interface.ts
│   ├── collectors/
│   │   ├── aws/
│   │   ├── azure/
│   │   ├── gcp/
│   │   ├── proxmox/
│   │   ├── vmware/
│   │   └── fixtures/           # Deterministic mock datasets + mutation scenarios
│   ├── sync/
│   │   ├── netbox.client.ts    # Typed NetBox REST/GraphQL wrapper
│   │   ├── sync.engine.ts      # Create / Update / Decommission logic
│   │   └── drift.detector.ts   # Field-level diff & orphan detection
│   ├── jobs/
│   │   ├── scheduler.ts        # Periodic enqueue per platform
│   │   └── collector.worker.ts # BullMQ worker executing collect -> normalize -> sync
│   ├── persistence/            # Postgres migrations & repositories (runs, snapshots, findings)
│   └── api/                    # Health, manual trigger, sync runs, drift & orphan reports
├── test/                       # Unit + integration tests
├── docs/
│   ├── architecture.md         # Architecture diagram & design decisions
│   └── demo.md                 # Step-by-step evaluation & demo walkthrough
└── README.md                   # Quickstart & deployment instructions
```

---

## 4. Canonical Normalization Model

Every platform collector maps raw provider payloads into one canonical schema before hashing or syncing:

| Field | Type | Notes |
| :--- | :--- | :--- |
| `externalId` | `string` | Unique provider ID (e.g. `i-0abc123`, `vm-104`) |
| `provider` | `enum` | `aws \| azure \| gcp \| proxmox \| vmware` |
| `hostname` | `string` | Normalized lowercase FQDN / VM name |
| `ips` | `string[]` | Sorted IPv4/IPv6 addresses (primary flagged) |
| `os` | `string` | Normalized OS family/version |
| `cpuCores` | `number` | vCPU count |
| `ramMb` | `number` | Memory in MB |
| `diskGb` | `number` | Total provisioned disk in GB |
| `tags` | `Record<string, string>` | Normalized key/value tags |
| `owner` | `string \| null` | Extracted from `owner` / `team` tag |
| `powerState` | `enum` | `running \| stopped \| suspended \| unknown` |
| `clusterRegion` | `string` | Region/AZ or Proxmox/vSphere cluster name |
| `checksum` | `string` | SHA-256 of canonical fields for fast idempotency |

---

## 5. Phased Implementation Plan

### Phase 1: Infrastructure & NetBox Bootstrap (~1.5–2 hrs)
* Set up `docker-compose.yml` with NetBox, PostgreSQL, and Redis.
* Write `scripts/bootstrap-netbox.ts` (idempotent) to create:
  * NetBox **Cluster Types** & **Clusters** (e.g., `aws-us-east-1`, `proxmox-lab`, `vmware-dc1`, `azure-eastus`, `gcp-us-central1`).
  * NetBox **Custom Fields** on Virtual Machines (`external_id`, `provider`, `owner`, `last_synced_at`, `source_checksum`).
  * NetBox **Tags** (`managed-by-inventory-sync`, `orphaned`, `drifted`).

### Phase 2: Collectors & Normalization (~2–3 hrs)
* Define `NormalizedVM` schema and `PlatformCollector` interface.
* Implement all 5 collectors (`aws`, `azure`, `gcp`, `proxmox`, `vmware`) with:
  * A clean `mock` adapter backed by realistic JSON fixtures (including multi-NICs, missing owner tags, stopped VMs).
  * A `live` adapter using the respective SDK/REST client when credentials are configured.
* Add unit tests verifying each platform's raw payload normalizes to the exact canonical format.

### Phase 3: Scheduler, Queue & Snapshot Persistence (~2–3 hrs)
* Create PostgreSQL tables:
  * `sync_runs` (id, provider, status, started_at, finished_at, counts: created/updated/decommissioned/unchanged)
  * `vm_snapshots` (provider, external_id, raw_payload, normalized_payload, checksum, seen_at)
  * `drift_orphan_reports` (id, run_id, type: `drift | orphan | missing_owner`, vm_name, details_json, detected_at)
* Wire BullMQ scheduler + worker so each platform runs on a configurable cron interval and can also be triggered on-demand via `POST /api/sync/:provider`.

### Phase 4: Idempotent NetBox Sync Engine (~2.5–3 hrs)
* Implement `NetBoxClient` for Virtual Machines, VM Interfaces, and IP Addresses.
* Implement `SyncEngine`:
  * Match existing NetBox VMs by `(provider, external_id)` custom fields.
  * **Create:** VM + primary interface + IP assignment if not present.
  * **Update:** Only patch fields that changed (skip if `source_checksum` matches).
  * **Decommission:** If a previously synced VM disappears from a full collection run, mark its NetBox status as `decommissioning` / `offline` (rather than hard-deleting) and tag it.

### Phase 5: Drift & Orphan Reporting (~2 hrs)
* **Drift Detection:** Compare NetBox's current VM fields (`vcpus`, `memory`, `disk`, `status`, `primary_ip`) against the latest `NormalizedVM` from the source platform; record field-level diffs if NetBox was edited out-of-band.
* **Orphan Detection:**
  * *NetBox orphans:* VMs in NetBox not seen in any collector run within the threshold window.
  * *Governance orphans:* Active VMs missing required metadata (e.g., `owner === null`).
* Expose `GET /api/reports/drift`, `GET /api/reports/orphans`, and `GET /api/runs` (plus a clean CLI/table formatter).

### Phase 6: Tests, Docs & Demo Packaging (~2–3 hrs)
* Write integration tests covering:
  1. Initial sync creates expected VMs/IPs in NetBox.
  2. Immediate re-sync is a strict no-op (`0` writes).
  3. Manual NetBox edit triggers a drift finding.
  4. Removing a VM from source marks it decommissioned and flags an orphan report.
* Finalize `README.md` (1-command setup), `docs/architecture.md` (with diagrams), and `docs/demo.md` (with sample outputs/screenshots).

---

## 6. Evaluation & Demo Walkthrough

The `scripts/demo-scenario.ts` script will let the reviewer verify all core workflows in under 2 minutes:
1. **Start stack:** `docker compose up -d` → `npm run bootstrap`
2. **Initial Sync:** Trigger sync across all 5 platforms → VMs, IPs, clusters, and tags appear in NetBox.
3. **Idempotency Check:** Re-run sync → `0 created, 0 updated, 0 decommissioned`.
4. **Drift Simulation:** Mutate a VM's CPU/RAM in NetBox → run sync/audit → `GET /api/reports/drift` reports exact field mismatch.
5. **Decommission & Orphan Check:** Switch fixture to "after-decommission" dataset → run sync → VM status transitions to `offline`/`decommissioning` in NetBox and appears in `GET /api/reports/orphans`.
