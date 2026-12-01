# Live Sandbox Connection Guide

By default, all 5 collectors run in `mock` mode so the prototype works out of the box. Follow the steps below to create and connect **actual live sandboxes** for any platform and verify end-to-end live syncing.

---

## Quick Live Verification Workflow (Applies to Any Provider)

1. Update `.env` with `COLLECTOR_MODE_<PROVIDER>=live` and the provider credentials below.
2. Recreate `inventory-app` so the container loads the updated `.env`:
   ```bash
   docker compose up -d inventory-app
   ```
3. Trigger a live sync and inspect the results:
   ```bash
   curl -X POST http://localhost:3100/api/sync/<provider>
   curl http://localhost:3100/api/runs
   curl http://localhost:3100/api/vms
   ```

   - In `/api/runs`, verify `"mode": "live"` for `<provider>`.
   - Open NetBox at `http://localhost:8000` (`admin` / `admin`) → **Virtualization → Virtual Machines** to inspect the synced VM, IP, cluster, and `external_id`.
   - _(Optional)_ Stop or terminate the VM in the cloud/hypervisor and re-run `curl -X POST http://localhost:3100/api/sync/<provider>` to verify NetBox transitions it to `offline` or `decommissioning`.

---

## 1. AWS EC2 (Fastest Live Sandbox — Free Tier)

1. **Create a read-only IAM user in AWS:**
   - AWS Console → **IAM → Users → Create user** (e.g. `vm-inventory-ro`).
   - Attach policy: `AmazonEC2ReadOnlyAccess`.
   - Under **Security credentials**, create an **Access key** (`Application running outside AWS`).
2. **Launch a test EC2 instance:**
   - EC2 Console → **Launch instance** (`t2.micro` / `t3.micro`, Amazon Linux or Ubuntu).
   - Add tags: `Name=live-test-vm-01` and `owner=platform-team`.
3. **Update `.env`:**
   ```env
   COLLECTOR_MODE_AWS=live
   AWS_REGION=us-east-1
   AWS_ACCESS_KEY_ID=AKIA...
   AWS_SECRET_ACCESS_KEY=...
   ```
4. **Restart `inventory-app` & sync:**
   ```bash
   docker compose up -d inventory-app
   curl -X POST http://localhost:3100/api/sync/aws
   ```

---

## 2. Microsoft Azure VMs

1. Create a Service Principal with `Reader` role on your sandbox subscription:
   ```bash
   az ad sp create-for-rbac --name vm-inventory-reader --role Reader --scopes /subscriptions/<SUBSCRIPTION_ID>
   ```
2. Update `.env` with the output (`appId`, `password`, `tenant`):
   ```env
   COLLECTOR_MODE_AZURE=live
   AZURE_SUBSCRIPTION_ID=<SUBSCRIPTION_ID>
   AZURE_TENANT_ID=<TENANT_ID>
   AZURE_CLIENT_ID=<APP_ID>
   AZURE_CLIENT_SECRET=<PASSWORD>
   ```
3. Restart `inventory-app` and trigger sync:
   ```bash
   docker compose up -d inventory-app
   curl -X POST http://localhost:3100/api/sync/azure
   ```

---

## 3. Google Cloud Compute Engine (GCP)

1. Enable the Compute Engine API in a sandbox project and create a test `e2-micro` VM.
2. Generate a short-lived OAuth access token (for prototype testing):
   ```bash
   gcloud auth print-access-token
   ```
3. Update `.env`:
   ```env
   COLLECTOR_MODE_GCP=live
   GCP_PROJECT_ID=my-sandbox-project
   GCP_ZONE=us-central1-a
   GCP_ACCESS_TOKEN=<TOKEN>
   ```
4. Restart `inventory-app` and trigger sync:
   ```bash
   docker compose up -d inventory-app
   curl -X POST http://localhost:3100/api/sync/gcp
   ```

---

## 4. Proxmox VE (Home Lab / Nested VM Sandbox)

1. In Proxmox UI: **Datacenter → Permissions → API Tokens → Add**.
   - User: `root@pam` (or dedicated `inventory@pam` with `PVEAuditor` role)
   - Token ID: `sync` (uncheck _Privilege Separation_ or grant `PVEAuditor` on `/`)
2. Update `.env`:
   ```env
   COLLECTOR_MODE_PROXMOX=live
   PROXMOX_URL=https://192.168.1.50:8006
   PROXMOX_TOKEN_ID=inventory@pam!sync
   PROXMOX_TOKEN_SECRET=<SECRET_UUID>
   ```
   _(If using a self-signed cert in a local lab, set `NODE_TLS_REJECT_UNAUTHORIZED=0` only in your local sandbox environment.)_
3. Restart `inventory-app` and trigger sync:
   ```bash
   docker compose up -d inventory-app
   curl -X POST http://localhost:3100/api/sync/proxmox
   ```

---

## 5. VMware vSphere / vCenter

1. Create a read-only user in vCenter (`Read-only` role at Datacenter/Cluster level).
2. Update `.env`:
   ```env
   COLLECTOR_MODE_VMWARE=live
   VMWARE_URL=https://vcenter.lab.local
   VMWARE_USERNAME=inventory-ro@vsphere.local
   VMWARE_PASSWORD=<PASSWORD>
   ```
3. Restart `inventory-app` and trigger sync:
   ```bash
   docker compose up -d inventory-app
   curl -X POST http://localhost:3100/api/sync/vmware
   ```
