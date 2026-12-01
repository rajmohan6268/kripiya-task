# Demo Walkthrough

This walkthrough demonstrates all core workflows of the VM Inventory Management Tool.

## Step 1: Start Stack & Bootstrap NetBox

```bash
docker compose up -d --build
npm run bootstrap
```

## Step 2: Run Automated Demo Script

```bash
npm run demo
```

### What Happens in Each Stage

1. **Initial Baseline Sync (`POST /api/sync?scenario=baseline`)**
   - Collects VMs from AWS (2), Azure (1), GCP (1), Proxmox (2), and VMware (1).
   - Creates clusters, VMs, interfaces, and primary IPv4 addresses in NetBox.
   - Flags `batch-worker-02.aws.internal` as a `missing_owner` governance finding.

2. **Idempotency Verification (Immediate Re-Sync)**
   - Runs `POST /api/sync?scenario=baseline` again.
   - Checksums match NetBox `custom_fields.source_checksum`, resulting in `created: 0, updated: 0, decommissioned: 0, unchanged: N`.

3. **Drift Detection (Manual NetBox Edit)**
   - Edit any synced VM's `vcpus` or `memory` in NetBox UI (`http://localhost:8000`).
   - Run `POST /api/sync`.
   - Check `GET /api/reports/drift`: reports the exact field mismatch (`netboxValue` vs. `sourceValue`) and reconciles NetBox back to the authoritative source state.

4. **Decommission & Orphan Detection (`POST /api/sync?scenario=decommission`)**
   - Simulates `i-0a1b2c3d4e5f00002` being terminated in AWS.
   - `SyncEngine` transitions the VM's NetBox status to `decommissioning`, applies the `orphaned` tag, and logs an `orphan` entry in `GET /api/reports/orphans`.
