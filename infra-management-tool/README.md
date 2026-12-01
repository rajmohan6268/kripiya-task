# Infrastructure Management Tool — Technical Evaluation Submission

A self-service infrastructure provisioning portal (similar to VMware vRealize Automation / Aria) for **Proxmox VE** and **public cloud (AWS)**, built with **React + TypeScript**, **Node.js + TypeScript (Fastify)**, **PostgreSQL**, **Redis + BullMQ**, **Terraform/HCL generation**, **GitLab CI**, and **AWX**.

---

## Submission Deliverables

| Deliverable | Location |
| :--- | :--- |
| **Source Code & Tests** | `backend/`, `frontend/` |
| **Architecture Diagram & Justification** | [docs/architecture.md](docs/architecture.md) (also embedded below) |
| **Deployment & Live Integration Guide** | This [README.md](README.md) & [docs/live-integrations.md](docs/live-integrations.md) |
| **Demo Walkthrough** | Step-by-step section below |

---

## Architecture

```mermaid
flowchart TB
    UI["React + TypeScript Portal (:5173)\n(Catalog, Forms, Approvals, Quotas, Timeline)"] -->|"REST + SAML/LDAP Role"| API["Fastify API (:3200)"]
    API --> PG[("PostgreSQL (:5434)\n(Quotas, Blueprints, Requests, Events)")]
    API --> Q["Redis / BullMQ (:6381)"]
    Q --> WRK["Provisioning Worker"]
    WRK --> HCL["Terraform HCL Generator\n(Proxmox VE & AWS)"]
    WRK --> GL["GitLab CI Adapter (mock | live)"]
    WRK --> AWX["AWX Adapter (mock | live)"]
    WRK --> PG
```

---

## RBAC Matrix (SAML 2.0 / LDAP Group Mapping)

| Demo Persona | SAML/LDAP Group | Mapped Role | Allowed Actions | Blocked Actions (`403 Forbidden`) |
| :--- | :--- | :--- | :--- | :--- |
| **Rajmohan** | `cn=developers,...` | `requester` | Browse catalog, submit requests, view HCL & timeline, view quotas, **destroy own** `COMPLETED` VMs | Approve/reject requests; destroy another user's VM |
| **Ananya** | `cn=infra-approvers,...` | `approver` | All `requester` actions + **Approve / Reject** `PENDING_APPROVAL` requests | Destroy another user's VM |
| **Vikram** | `cn=infra-admins,...` | `admin` | All `requester` & `approver` actions + **Destroy any user's** `COMPLETED` VMs | — |

---

## End-to-End Request Lifecycle

1. **Submit (`POST /api/requests`):**
   - Resolves user & RBAC role from SAML/LDAP group mapping.
   - Atomically checks & reserves team quota (`max_vms`, `max_vcpu`, `max_ram_gb`, `max_disk_gb`) in PostgreSQL (`FOR UPDATE`). Returns `409 QuotaExceeded` if limits are exceeded.
   - Generates Terraform HCL (`bpg/proxmox` or `hashicorp/aws`).
   - Evaluates approval policy: `dev` (`vCPU <= 4` and `RAM <= 8 GB`) auto-approves to `PROVISIONING`; `prod` or larger specs enter `PENDING_APPROVAL`.
2. **Approval Gate (`POST /api/requests/:id/approve` | `/reject`):**
   - Guarded by `approver` or `admin`. Approving enqueues provisioning; rejecting marks `REJECTED` and releases reserved quota.
3. **Orchestration (BullMQ Worker):**
   - **GitLab CI (`PROVISIONING` → `CONFIGURING`):** Triggers Terraform `apply` pipeline (`mock` or live GitLab API) and records pipeline ID + IP.
   - **AWX (`CONFIGURING` → `COMPLETED`):** Launches post-provisioning playbook (`mock` or live AWX API) and records job ID.
   - On failure, marks `FAILED` and releases reserved quota.
4. **Day-2 Destroy (`POST /api/requests/:id/destroy`):**
   - Guarded by resource owner (`requester`) or `admin`. Triggers Terraform `destroy`, marks `DESTROYED`, and reclaims team quota.

---

## Reviewer Step-by-Step Setup & Evaluation

### Prerequisites
- **Node.js** `>= 20` (tested on `v22`)
- **Docker** & **Docker Compose**

### 1. Run Backend Typecheck, Unit Tests & Frontend Build
```bash
cd backend
npm install
npm run lint
npm test

cd ../frontend
npm install
npm run build
```
Expected: Backend TypeScript check + `3` Vitest tests pass (`RBAC`, `Approval Policy`, `Terraform HCL Generation`), and Frontend Vite build succeeds.

### 2. Start the Full Stack
```bash
cd ..
cp .env.example .env
docker compose up -d --build
```
- **Web Portal:** `http://localhost:5173`
- **Backend API:** `http://localhost:3200`

### 3. End-to-End Demo Walkthrough (`http://localhost:5173`)
1. **Requester — Auto-Approved Dev Provisioning:**
   - Keep persona as **Rajmohan (`developers → requester`)**.
   - Select **Proxmox VE Standard VM**, keep `dev` (`2 vCPU, 4 GB RAM, 40 GB Disk`), and click **Generate HCL & Submit Request**.
   - Watch status advance `PROVISIONING` → `CONFIGURING` → `COMPLETED`, then click **Inspect** to view the execution timeline and generated HCL.
2. **Approver — Prod Approval Flow:**
   - Submit a **Public Cloud EC2 Instance** with environment `prod` (enters `PENDING_APPROVAL`).
   - Switch the top-right persona dropdown to **Ananya (`infra-approvers → approver`)**, open **Approvals**, and click **Approve**.
   - Watch it transition through `PROVISIONING` → `CONFIGURING` → `COMPLETED`.
3. **Quota Enforcement:**
   - Open **Quotas & RBAC** to inspect team usage bars (`Platform Engineering`).
   - Submit a request exceeding remaining `vCPU` or `RAM`—the portal displays `QuotaExceeded` (`409`).
4. **Admin / Requester — Day-2 Destroy & Quota Reclaim:**
   - Switch to **Vikram (`infra-admins → admin`)** (or the owning **Requester**), open **Requests**, and click **Destroy** on a `COMPLETED` VM.
   - Status moves to `DESTROYED` and team quota is reclaimed.

---

## Connecting Live Systems (GitLab CI, AWX, Proxmox VE, AWS, LDAP/SAML)

All integrations default to `mock` mode for zero-dependency local evaluation. To connect live instances, follow [docs/live-integrations.md](docs/live-integrations.md).
