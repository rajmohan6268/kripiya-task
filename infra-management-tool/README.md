# Infrastructure Management Tool — Technical Evaluation Submission

A self-service infrastructure provisioning portal (similar to VMware vRealize Automation / Aria) for **Proxmox VE** and **public cloud (AWS)**, built with **React + TypeScript**, **Node.js + TypeScript (Fastify)**, **PostgreSQL**, **Redis + BullMQ**, **Terraform/HCL generation**, **GitLab CI**, and **AWX**.

---

## Submission Deliverables

| Deliverable                                | Location                                                                                                                              |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| **Source Code & Tests**                    | `backend/`, `frontend/`                                                                                                               |
| **Submission & Reviewer Guide (PDF + MD)** | [InfraPortal-Submission-Guide.pdf](InfraPortal-Submission-Guide.pdf) & [docs/SUBMISSION_GUIDE.md](docs/SUBMISSION_GUIDE.md)           |
| **Architecture Diagram & Justification**   | [docs/architecture.md](docs/architecture.md) (also embedded below)                                                                    |
| **Deployment & Live Integration Guide**    | This [README.md](README.md) & [docs/live-integrations.md](docs/live-integrations.md)                                                  |
| **Demo Walkthrough**                       | Step-by-step section below                                                                                                            |

---

## Architecture

```mermaid
flowchart TB
    UI["React + TypeScript Portal (:5173)\n(Login, Catalog, Approvals & Policies, Quotas, Users)"] -->|"REST + Bearer JWT (LDAP/SAML)"| API["Fastify API (:3200)"]
    API --> PG[("PostgreSQL (:5434)\n(Users, Policies, Quotas, Requests, Audit Logs)")]
    API --> Q["Redis / BullMQ (:6381)\n(Provisioning Queue & Token Denylist)"]
    Q --> WRK["Provisioning Worker"]
    WRK --> HCL["Terraform HCL Generator\n(Proxmox VE & AWS)"]
    WRK --> GL["GitLab CI Adapter (mock | live)"]
    WRK --> AWX["AWX Adapter (mock | live)"]
    WRK --> PG
```

---

## RBAC Matrix (SAML 2.0 / LDAP Group Mapping)

| Seeded User               | SAML/LDAP Group          | Mapped Role | Allowed Actions                                                                                                       | Blocked Actions (`403 Forbidden`)                                            |
| :------------------------ | :----------------------- | :---------- | :-------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| **Rajmohan** (`rajmohan`) | `cn=developers,...`      | `requester` | Browse catalog, submit requests, view HCL & timeline, view quotas & policies, **destroy own** `COMPLETED` VMs         | Approve/reject requests; manage users or policies; destroy another user's VM |
| **Ananya** (`ananya`)     | `cn=infra-approvers,...` | `approver`  | All `requester` actions + **Approve / Reject** `PENDING_APPROVAL` requests                                            | Manage users or policies; destroy another user's VM                          |
| **Vikram** (`vikram`)     | `cn=infra-admins,...`    | `admin`     | Full access: **Users (Admin) CRUD**, **Approval Policies config**, **Audit Logs**, and **Destroy any** `COMPLETED` VM | —                                                                            |

_(Default seeded password for all 3 LDAP users in `mock` mode: `password123`, stored as salted `scrypt` hashes in PostgreSQL.)_

---

## End-to-End Request Lifecycle

1. **Authenticate (`LoginScreen` → `POST /api/auth/ldap/login` or `POST /api/auth/saml/callback`):**
   - Issues a signed HMAC-SHA256 Bearer token with a unique `jti`.
   - `POST /api/auth/logout` revokes the `jti` in Redis until expiry and logs `USER_LOGOUT` in `audit_logs`.
2. **Submit (`POST /api/requests`):**
   - Atomically checks & reserves team quota (`max_vms`, `max_vcpu`, `max_ram_gb`, `max_disk_gb`) in PostgreSQL (`FOR UPDATE`). Returns `409 QuotaExceeded` if limits are exceeded.
   - Generates Terraform HCL (`bpg/proxmox` or `hashicorp/aws`).
   - Evaluates the live PostgreSQL `approval_policies` rule for the target environment (`auto`, `threshold`, or `manual`).
3. **Approval Gate (`POST /api/requests/:id/approve` | `/reject`):**
   - Guarded by `approver` or `admin`. Approving logs `REQUEST_APPROVED` and enqueues provisioning; rejecting marks `REJECTED` and releases reserved quota.
4. **Orchestration (BullMQ Worker):**
   - **GitLab CI (`PROVISIONING` → `CONFIGURING`):** Triggers Terraform `apply` pipeline (`mock` or live GitLab API) and records pipeline ID + IP.
   - **AWX (`CONFIGURING` → `COMPLETED`):** Launches post-provisioning playbook (`mock` or live AWX API) and records job ID.
5. **Day-2 Destroy (`POST /api/requests/:id/destroy`):**
   - Guarded by owner (`requester`) or `admin`. Triggers Terraform `destroy`, marks `DESTROYED`, logs `RESOURCE_DESTROY_TRIGGERED`, and reclaims team quota.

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

Expected: Backend TypeScript check + `6` Vitest tests pass (`RBAC`, `SAML/LDAP`, `scrypt` password hashing, `Approval Policies`, `Terraform HCL Generation`), and Frontend Vite build succeeds.

### 2. Start the Full Stack

```bash
cd ..
cp .env.example .env
docker compose up -d --build
```

- **Web Portal:** `http://localhost:5173`
- **Backend API:** `http://localhost:3200`

### 3. End-to-End Demo Walkthrough (`http://localhost:5173`)

1. **Sign In (LDAP or SAML 2.0):**
   - On the **InfraPortal Sign In** screen, sign in as `rajmohan` / `password123` (or click **SAML SSO: Rajmohan (Requester)**).
2. **Requester — Auto-Approved Dev Provisioning:**
   - Select **Proxmox VE Standard VM**, keep `dev` (`2 vCPU, 4 GB RAM, 40 GB Disk`, `7 days` lease), review the live **`$/mo` Cost Estimate** & **Policy Gate Preview**, and click **Generate HCL & Submit Request**.
   - Watch status advance `PROVISIONING` → `CONFIGURING` → `COMPLETED`, then use **Search/Filter** and click **Inspect** to view the execution timeline, generated HCL, and **Download `main.tf`**.
3. **Approver — Prod Approval Flow:**
   - Submit a **Public Cloud EC2 Instance** with environment `prod` (enters `PENDING_APPROVAL`).
   - Click **Logout** in the top header, sign in as **Ananya** (`ananya` / `password123` or SAML SSO), open **Approvals**, and click **Approve**.
4. **Admin — Approval Policies, Quota Editor, User CRUD & Audit Logs:**
   - **Logout** and sign in as **Vikram** (`vikram` / `password123` or SAML SSO).
   - Open **Approvals** to edit environment rules (`auto` / `threshold` / `manual` and `Max Auto vCPU / RAM`).
   - Open **Quotas & RBAC** to click **Edit Limits** on a team quota card and inspect the immutable **Audit Log**.
   - Open **Users (Admin)** to create, update roles, or delete users (new users can immediately sign in via LDAP).
5. **Day-2 Lifecycle (Renew, Destroy & Auto-Reclaim):**
   - Open **Requests** and click **Renew (+72h)** on a leased VM or **Destroy** on any `COMPLETED` VM → status moves to `DESTROYED` and team quota is reclaimed (expired leases are also auto-reclaimed every 60s).

---

## Switching to Live Instances (GitLab CI, AWX, Proxmox VE, AWS, LDAP/SAML)

All external integrations default to `mock` mode for zero-dependency local evaluation. To connect live systems:

1. Update `.env` with `GITLAB_MODE=live`, `AWX_MODE=live`, `AUTH_MODE=ldap` (or `saml`), a strong `SESSION_SECRET`, and your target credentials.
2. Recreate the backend container:
   ```bash
   docker compose up -d backend
   ```
3. See the full step-by-step configuration guide in [docs/live-integrations.md](docs/live-integrations.md).
