# VM Inventory Management Tool

A multi-platform VM inventory collector and reconciliation service that pulls VM data from **AWS, Azure, GCP, Proxmox VE, and VMware vSphere**, normalizes it into a canonical schema, and syncs it idempotently into **NetBox** as the single source of truth—with drift detection, orphan reporting, and governance checks.

## Features

- **5 Pluggable Collectors:** AWS, Azure, GCP, Proxmox, VMware (each supporting `mock` and `live` modes).
- **Canonical Normalization & Checksum:** Maps hostname, IPs, OS, CPU/RAM/disk, tags, owner, power state, and cluster/region into a unified model with SHA-256 checksums.
- **Idempotent NetBox Sync:** Creates, patches, and soft-decommissions VMs, interfaces, and primary IPv4 addresses in NetBox.
- **Scheduled & On-Demand Execution:** BullMQ + Redis repeatable jobs per provider plus `POST /api/sync` API triggers.
- **Drift & Orphan Reporting:** Detects out-of-band NetBox edits (`drift`), disappeared VMs (`orphan`), and missing owner tags (`missing_owner`).

## Quickstart (Local Mock Mode with NetBox)

1. **Copy environment configuration:**
   ```bash
   cp .env.example .env
   ```

2. **Start NetBox, PostgreSQL, Redis, and the Inventory Service:**
   ```bash
   docker compose up -d --build
   ```
   *(NetBox takes ~60–90 seconds on first boot to run initial migrations.)*

3. **Seed NetBox custom fields, tags, and cluster types:**
   ```bash
   npm install
   npm run bootstrap
   ```

4. **Run the end-to-end demo scenario:**
   ```bash
   npm run demo
   ```

5. **Open NetBox UI:**
   Visit `http://localhost:8000` (login: `admin` / `admin`) → **Virtualization → Virtual Machines**.

## API Endpoints

- `GET /health` — Service health check
- `POST /api/sync?scenario=baseline|decommission&async=true|false` — Trigger sync across all 5 providers
- `POST /api/sync/:provider` — Trigger sync for a single provider (`aws`, `azure`, `gcp`, `proxmox`, `vmware`)
- `GET /api/vms` — List active normalized VM snapshots from PostgreSQL
- `GET /api/runs` — List recent sync runs and counts
- `GET /api/reports/drift` — List detected NetBox vs. source drift findings
- `GET /api/reports/orphans` — List decommissioned/orphaned VMs and missing-owner findings

## Documentation

- [Architecture & Data Flow](docs/architecture.md)
- [Live Sandbox Connection Guide](docs/live-sandbox-setup.md)
- [Demo Walkthrough](docs/demo.md)

## Running Tests

```bash
npm test
npm run lint
```
