# Live Sandbox Connection Guide

By default, all 5 collectors run in `mock` mode so the prototype works out of the box. Follow the steps below to create and connect **actual live sandboxes** for any platform.

---

## 1. AWS EC2 (Real AWS Free Tier or LocalStack)

### Option A: Real AWS Sandbox
1. Create a read-only IAM user or role with the `AmazonEC2ReadOnlyAccess` policy.
2. Generate an Access Key ID and Secret Access Key.
3. Launch a `t2.micro` / `t3.micro` EC2 instance (with tags `Name` and `owner`).
4. Update `.env`:
   ```env
   COLLECTOR_MODE_AWS=live
   AWS_REGION=us-east-1
   AWS_ACCESS_KEY_ID=AKIA...
   AWS_SECRET_ACCESS_KEY=...
   ```
5. Trigger a live sync:
   ```bash
   curl -X POST http://localhost:3000/api/sync/aws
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
3. Trigger sync: `curl -X POST http://localhost:3000/api/sync/azure`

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
4. Trigger sync: `curl -X POST http://localhost:3000/api/sync/gcp`

---

## 4. Proxmox VE (Home Lab / Nested VM Sandbox)

1. In Proxmox UI: **Datacenter → Permissions → API Tokens → Add**.
   * User: `root@pam` (or dedicated `inventory@pam` with `PVEAuditor` role)
   * Token ID: `sync` (uncheck *Privilege Separation* or grant `PVEAuditor` on `/`)
2. Update `.env`:
   ```env
   COLLECTOR_MODE_PROXMOX=live
   PROXMOX_URL=https://192.168.1.50:8006
   PROXMOX_TOKEN_ID=inventory@pam!sync
   PROXMOX_TOKEN_SECRET=<SECRET_UUID>
   ```
   *(If using a self-signed cert in local dev, start Node with `NODE_TLS_REJECT_UNAUTHORIZED=0` only in local sandbox.)*
3. Trigger sync: `curl -X POST http://localhost:3000/api/sync/proxmox`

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
3. Trigger sync: `curl -X POST http://localhost:3000/api/sync/vmware`
