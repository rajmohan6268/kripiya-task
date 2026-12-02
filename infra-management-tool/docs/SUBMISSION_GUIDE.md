# InfraPortal — Infrastructure Management Tool

**Technical Evaluation Submission & Reviewer Guide**

---

## 1. Executive Summary & Live Cloud Demo

**InfraPortal** is a self-service infrastructure provisioning and governance portal (modeled after VMware vRealize Automation / Aria) for **Proxmox VE** and **Public Cloud (AWS)**. It provides a React + TypeScript portal with 5 core modules (**Service Catalog**, **Requests**, **Approvals**, **Quotas & RBAC**, **Users (Admin)**), Terraform/HCL generation, GitLab CI and AWX orchestration, atomic team quota enforcement, configurable environment approval policies, Day-2 VM lease auto-reclaim, and RBAC via SAML 2.0 / LDAP.

### Live Deployed Demo (Render + Upstash Redis + PostgreSQL)
- **Web Portal:** https://infra-portal-ui.onrender.com/
- **Backend API Health:** https://infra-portal-api.onrender.com/health
- **Demo Credentials (Seeded Mock Data):**
  - `rajmohan` / `password123` (`requester`)
  - `ananya` / `password123` (`approver`)
  - `vikram` / `password123` (`admin`)
  - *(Note: Hosted on Render Free Tier—if the service has been idle for 15+ minutes, the first request may take ~30–50 seconds to wake up.)*

---

## 2. System Architecture

```mermaid
flowchart TB
    UI["React + TypeScript Portal (:5173)\nLogin | Service Catalog | Requests | Approvals | Quotas & RBAC | Users"] -->|"REST + Signed Bearer JWT"| API["Fastify API (:3200)"]
    API --> PG[("PostgreSQL (:5434)\nUsers, Quotas, Blueprints, Policies,\nRequests, Events, Audit Logs")]
    API --> Q["Redis / BullMQ (:6381)\nProvisioning Queue, Lease Reaper & Token Denylist"]
    Q --> WRK["Orchestrator Worker"]
    WRK --> HCL["Terraform HCL Generator\n(Proxmox VE & AWS)"]
    WRK --> GL["GitLab CI Adapter (mock | live)"]
    WRK --> AWX["AWX Adapter (mock | live)"]
    WRK --> PG
```

---

## 3. Automatic Seeded Data (Created on First Startup)

When `backend` starts (`runMigrationsAndSeed` in `backend/src/persistence/db.ts`), PostgreSQL is automatically seeded idempotently:

### A. Seeded Users & LDAP Login Credentials (`portal_users`)

_(All seeded users have password `password123`, stored as salted `scrypt` hashes. You can sign in using either **Username** or **Email** on the Login Screen.)_

| Username   | Email                  | Password      | SAML / LDAP Group DN                             | Role        | Team           |
| :--------- | :--------------------- | :------------ | :----------------------------------------------- | :---------- | :------------- |
| `rajmohan` | `rajmohan@example.com` | `password123` | `cn=developers,ou=groups,dc=example,dc=com`      | `requester` | `platform-dev` |
| `ananya`   | `ananya@example.com`   | `password123` | `cn=infra-approvers,ou=groups,dc=example,dc=com` | `approver`  | `platform-dev` |
| `vikram`   | `vikram@example.com`   | `password123` | `cn=infra-admins,ou=groups,dc=example,dc=com`    | `admin`     | `platform-dev` |

### B. Seeded Team Quotas (`team_quotas`)

| Team ID        | Team Name            | Max VMs | Max vCPU | Max RAM (GB) | Max Disk (GB) |
| :------------- | :------------------- | :-----: | :------: | :----------: | :-----------: |
| `platform-dev` | Platform Engineering |    6    |    24    |      64      |      500      |
| `core-prod`    | Core Production      |   10    |    48    |     128      |     1000      |

### C. Seeded Catalog Blueprints (`catalog_blueprints`)

| ID                  | Blueprint Name            | Target    | Defaults              | OS Options                                   |
| :------------------ | :------------------------ | :-------- | :-------------------- | :------------------------------------------- |
| `proxmox-vm`        | Proxmox VE Standard VM    | `proxmox` | 2 vCPU, 4 GB, 40 GB   | Ubuntu 24.04 LTS, Rocky Linux 9.4, Debian 12 |
| `aws-ec2-app`       | Public Cloud EC2 Instance | `aws`     | 4 vCPU, 8 GB, 80 GB   | Amazon Linux 2023, Ubuntu 24.04 LTS          |
| `proxmox-app-stack` | Proxmox App + DB Stack    | `proxmox` | 8 vCPU, 16 GB, 160 GB | Ubuntu 24.04 LTS, Rocky Linux 9.4            |

### D. Seeded Environment Approval Policies (`approval_policies`)

| Environment | Policy Name                | Mode        | Auto-Approve Limit                   |
| :---------- | :------------------------- | :---------- | :----------------------------------- |
| `dev`       | Dev Sandbox Auto-Approval  | `threshold` | Up to 4 vCPU / 8 GB RAM              |
| `staging`   | Staging Threshold Gate     | `threshold` | Up to 4 vCPU / 8 GB RAM              |
| `prod`      | Production Strict Approval | `manual`    | Always requires `approver` / `admin` |

---

## 4. Portal Modules & Functionalities (Detailed Breakdown)


### 1. Authentication & RBAC (`LoginScreen.tsx`, `rbac.ts`, `password.ts`)

- **Auth Gate:** All portal views require an authenticated session (`token`); unauthenticated visitors are directed to `LoginScreen`.
- **LDAP Sign-In (`POST /api/auth/ldap/login`):**
  - In `mock` mode, authenticates against PostgreSQL `portal_users` (passwords stored as salted `scrypt` hashes).
  - In `ldap` mode, binds and searches a live LDAP directory via `ldapts` and reads `memberOf` group DNs.
- **SAML 2.0 SSO (`POST /api/auth/saml/callback`):** Parses SAML 2.0 XML `<NameID>` and `memberOf` / `Role` attributes, validates `NotOnOrAfter` expiry, `Audience`, and `<Signature>` presence, and maps groups to roles (`developers` → `requester`, `infra-approvers` → `approver`, `infra-admins` → `admin`).
- **Session Tokens & Logout Revocation:** Issues signed HMAC-SHA256 JWTs with a unique `jti`. Clicking **Logout** calls `POST /api/auth/logout`, adds the `jti` to a Redis denylist until expiry, and logs `USER_LOGOUT`.

### 2. Service Catalog (`CatalogTab.tsx`)

- **Multi-Target Blueprints:** Seeded templates for **Proxmox VE Standard VM**, **Public Cloud EC2 Instance (AWS)**, and **Proxmox App + DB Stack**.
- **Dynamic Request Form:** Configure VM Hostname, Environment (`dev`, `staging`, `prod`), Operating System, `vCPU`, `RAM (GB)`, `Disk (GB)`, and **Lease / TTL** (`1h`, `24h`, `7d`, `30d`, `Never`).
- **Real-Time Cost Estimator (`$/mo`):** Live monthly cost preview based on target cloud/hypervisor (`AWS` `1.45x` vs `Proxmox` `0.65x`) and resource sizing.
- **Live Policy Gate Preview:** Displays whether the request will auto-approve or require manual `approver` sign-off before submitting.

### 3. Requests & Orchestration Pipeline (`RequestsTab.tsx`, `hcl.generator.ts`, `orchestrator.ts`)

- **Terraform / HCL Generation:** Automatically generates valid `bpg/proxmox` or `hashicorp/aws` HCL for every request.
- **BullMQ Async State Machine:** Drives requests through `PENDING_APPROVAL` → `PROVISIONING` (GitLab CI) → `CONFIGURING` (AWX) → `COMPLETED` (or `REJECTED` / `FAILED` with automatic quota rollback).
- **Search & Filters:** Filter requests by VM hostname/IP/target, status, and environment.
- **Request Inspector:** View step-by-step execution timeline events, GitLab pipeline ID, AWX job ID, generated HCL, and **Download `main.tf`**.
- **Day-2 Lifecycle & Auto-Reclaim:**
  - **Renew (+72h):** Owner or `admin` can extend a leased VM's expiration (`POST /api/requests/:id/renew`).
  - **Destroy:** Owner or `admin` can trigger Terraform `destroy` (`POST /api/requests/:id/destroy`) and reclaim team quota.
  - **Lease Reaper:** A BullMQ job runs every 60 seconds (`reap_leases`) to automatically destroy expired `COMPLETED` VMs and release their quota.

### 4. Approvals & Governance Policies (`ApprovalsTab.tsx`, `policy.ts`)

- **Pending Approvals Queue:** `approver` and `admin` users can **Approve** (triggers GitLab + AWX pipeline) or **Reject** (releases reserved quota). Disabled for `requester`.
- **Aria-Style Environment Approval Policies:** Admins can configure per-environment rules (`dev`, `staging`, `prod`) between `auto` (always auto-approve), `threshold` (auto-approve up to `Max Auto vCPU` / `Max Auto RAM`), and `manual` (always require approver), or toggle rules on/off.

### 5. Quotas & RBAC (`QuotasTab.tsx`, `quota.service.ts`)

- **Atomic Quota Enforcement:** Reserves `1` VM, `vCPU`, `RAM`, and `Disk` inside a PostgreSQL `FOR UPDATE` transaction; rejects oversized requests with `409 QuotaExceeded` and releases quota on rejection, failure, or destroy.
- **Admin Team & Quota CRUD (`POST /api/teams`, `PATCH /api/quotas/:teamId`, `DELETE /api/teams/:teamId`):** Admins can create new teams with custom limits (**Create Team & Quota**), edit team names and quota limits (preventing limits below current usage), and delete unused teams (`409 TeamInUse` if users or requests are assigned).
- **Active Session & Immutable Audit Log:** Shows the signed-in user's role/groups and an admin-only `audit_logs` table recording approvals, policy changes, team/quota updates, lease renewals, destroys, and logouts.

### 6. Users (Admin) (`UsersTab.tsx`, `user.repository.ts`)

- **Admin-Only User CRUD (`GET/POST/PATCH/DELETE /api/users`):** Guarded by `admin` role (`403` for non-admins). Create new users (assigning Team, SAML/LDAP group DNs, and hashing passwords with `scrypt`), change team or role inline, or delete users (blocks deleting the currently signed-in admin). Newly created users can immediately sign in via LDAP.

---

## 5. Docker Compose Steps (Local Demo Setup)

### 1. Run Unit Tests & Build Verification

```bash
cd /Users/rajmohan/Documents/personal/kripiya/infra-management-tool/backend
npm install && npm run lint && npm test

cd ../frontend
npm install && npm run build
```

### 2. Configure `.env` for Local Testing (`mock` mode)

```bash
cd /Users/rajmohan/Documents/personal/kripiya/infra-management-tool
cp .env.example .env
```

Default `.env` runs all integrations in `mock` mode with zero external dependencies:

```env
PORT=3200
DATABASE_URL=postgresql://portal:portal_password@localhost:5434/infra_portal
REDIS_URL=redis://localhost:6381
AUTH_MODE=mock
SESSION_SECRET=dev-portal-session-secret-change-in-prod
GITLAB_MODE=mock
AWX_MODE=mock
```

### 3. Start All Containers

```bash
docker compose up -d --build
docker compose ps
```

- **Web Portal:** `http://localhost:5173`
- **Backend API:** `http://localhost:3200/health`
- **PostgreSQL:** `localhost:5434` (`portal` / `portal_password` / `infra_portal`)
- **Redis:** `localhost:6381`

_(To reset all seeded data cleanly: `docker compose down -v && docker compose up -d --build`.)_

---

## 6. Switching `.env` to Actual Live Environments

Update `.env` and run `docker compose up -d backend` to connect real infrastructure:

### Live GitLab CI & Proxmox/AWS Targets

```env
GITLAB_MODE=live
GITLAB_URL=https://gitlab.com
GITLAB_PROJECT_ID=12345678
GITLAB_TRIGGER_TOKEN=glptt-xxxxxxxx
GITLAB_PRIVATE_TOKEN=glpat-xxxxxxxx
GITLAB_REF=main

PROXMOX_ENDPOINT=https://proxmox.lab.local:8006/api2/json
PROXMOX_NODE=pve-node-1
PROXMOX_STORAGE=local-lvm

AWS_REGION=us-east-1
AWS_SUBNET_ID=subnet-0123456789abcdef0
```

### Live AWX / Ansible

```env
AWX_MODE=live
AWX_URL=https://awx.example.com
AWX_TOKEN=<AWX_OAUTH_TOKEN>
AWX_JOB_TEMPLATE_ID=12
```

### Live LDAP or SAML 2.0 (Disables Mock Demo Users)

```env
SESSION_SECRET=<32+-char-random-production-secret>

# Option A: Live LDAP
AUTH_MODE=ldap
LDAP_URL=ldap://ldap.example.com:389
LDAP_BIND_DN=cn=readonly,dc=example,dc=com
LDAP_BIND_PASSWORD=<BIND_PASSWORD>
LDAP_BASE_DN=ou=users,dc=example,dc=com

# Option B: Live SAML 2.0
# AUTH_MODE=saml
# SAML_REQUIRE_SIGNATURE=true
# SAML_AUDIENCE=https://infra-portal.example.com
```

---

## 7. Step-by-Step Guide to Test with Live Instances

1. **Prepare GitLab CI Repository:**
   - Add a `.gitlab-ci.yml` with a job that decodes `GENERATED_HCL_B64` (`echo "$GENERATED_HCL_B64" | base64 -d > main.tf`) and runs `terraform init` + `terraform $TF_ACTION -auto-approve`.
   - In GitLab **Settings → CI/CD → Variables**, add masked variables `PM_API_TOKEN_ID` / `PM_API_TOKEN_SECRET` (for Proxmox) and `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (for AWS).
   - Create a **Pipeline Trigger Token** and a **Project Access Token** (`api` scope) and place them in `.env`.
2. **Prepare AWX / Ansible:**
   - Create a Job Template accepting `target_host`, `vm_name`, `os_family`, and `environment` in `extra_vars`, and add its ID + OAuth token to `.env`.
3. **Restart Backend with Live `.env`:**
   ```bash
   docker compose up -d backend
   curl -s http://localhost:3200/health
   docker compose logs --tail=30 backend
   ```
4. **Run Live End-to-End Verification:**
   - Open `http://localhost:5173` and sign in via your live **LDAP** or **SAML** identity.
   - Submit a `dev` Proxmox or AWS request in **Service Catalog**.
   - In **Requests → Inspect**, confirm the real GitLab Pipeline ID/URL (`PROVISIONING → CONFIGURING`) and real AWX Job ID/URL (`CONFIGURING → COMPLETED`) appear, and verify the VM exists in Proxmox VE / AWS EC2.
   - Click **Destroy** to verify GitLab runs `terraform destroy` and team quota is reclaimed.
