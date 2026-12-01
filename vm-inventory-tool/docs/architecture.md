# Architecture Overview

## System Diagram

```mermaid
flowchart LR
    subgraph Sources["Platforms (Live or Mock)"]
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
        API["Fastify REST API"] --> SYNC
        API --> PG
    end

    Sources --> COL
    SYNC <-->|"REST API"| NB["NetBox v4.1\n(Single Source of Truth)"]
```

## Key Design Decisions

1. **Dual-Mode Collectors (`mock` | `live`):**
   Every collector implements `PlatformCollector` and shares the exact same `normalize()` pipeline for both mock fixtures and live API responses. Switching a platform to live requires only changing `COLLECTOR_MODE_<PROVIDER>=live` and adding credentials.

2. **Checksum-Driven Idempotency:**
   Each `NormalizedVM` computes a deterministic SHA-256 checksum over all canonical attributes. Before patching NetBox, `SyncEngine` compares `custom_fields.source_checksum` and checks for out-of-band drift. Unchanged VMs result in zero NetBox write calls.

3. **Soft Decommissioning:**
   When a previously synced VM disappears from a full platform collection, `SyncEngine` marks it `decommissioning` in NetBox, attaches the `orphaned` tag, and records an `orphan` finding rather than hard-deleting historical CMDB records.

4. **Drift Detection:**
   On every sync, `detectVmDrift()` compares NetBox's live fields (`name`, `vcpus`, `memory`, `disk`, `status`) against the authoritative platform state. Any manual out-of-band change in NetBox is logged to `drift_orphan_reports` and reconciled.
