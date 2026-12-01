# Implementation Plan: Infrastructure Management Tool (Option 3)

Prototype plan for the **Infrastructure Management Tool** in `task`: a self-service portal (similar to VMware vRealize Automation / Aria) for provisioning and managing infrastructure in **Proxmox VE** and **public cloud** (AWS/Azure/GCP), with a React + TypeScript frontend, Node.js + TypeScript API, Terraform/HCL generation, GitLab CI & AWX orchestration, request state tracking, approvals, quotas, and RBAC via SAML/LDAP.

---

## 1. Recommended Tech Stack

- **Frontend:** React + TypeScript + Vite (`:5173` — Service Catalog, Dynamic Request Forms, Approval Queue, Quota Dashboard, Request State Timeline, Generated HCL Preview)
- **Backend API:** Node.js + TypeScript (Fastify on `:3200`) — chosen over heavier frameworks for minimal boilerplate, fast container startup, explicit Zod validation, and direct control flow for RBAC, atomic PostgreSQL quota transactions, and BullMQ orchestration
- **Queue & Async Workers:** Redis (`:6381`) + BullMQ (drives multi-stage provisioning state transitions & retries)
- **Database:** PostgreSQL (`:5434` — catalog blueprints, requests, state transitions, quota allocations, audit log)
- **IaC & Automation:**
  - **Terraform / HCL Generator** (renders parameterized `main.tf` + `terraform.tfvars.json` per target: Proxmox VE, AWS EC2)
  - **GitLab CI API** (`live` trigger/status polling + `mock` pipeline runner for zero-dependency local demos)
  - **AWX / Ansible API** (`live` job template launch + `mock` post-provisioning playbook runner)
- **Auth & RBAC:** SAML 2.0 / LDAP adapter (`live` LDAP/SAML IdP + `mock` demo role switcher for `requester`, `approver`, `admin` mapped to LDAP/SAML groups)
- **Packaging:** Docker Compose (PostgreSQL + Redis + Backend API + Frontend Web UI)

---

## 2. Architecture Overview

```mermaid
flowchart TB
    UI["React + TypeScript Portal\n(Catalog, Forms, Approvals, Quotas, Timeline)"] -->|"REST + JWT/SAML Session"| API["Node.js + TypeScript API"]

    subgraph Auth["RBAC & Identity"]
        IDP["SAML 2.0 / LDAP Adapter\n(Live IdP or Demo Group Switcher)"]
    end

    API <--> IDP
    API --> PG[("PostgreSQL\n(Requests, Quotas, Resources, Audit)")]
    API --> Q["Redis / BullMQ"]

    subgraph Worker["Provisioning Orchestrator Worker"]
        HCL["Terraform / HCL Generator"]
        GL["GitLab CI Adapter\n(Live API or Mock Runner)"]
        AWX["AWX / Ansible Adapter\n(Live API or Mock Runner)"]
        HCL --> GL --> AWX
    end

    Q --> Worker
    Worker --> PG
    GL -.->|"Terraform Apply"| TARGETS["Proxmox VE / AWS / Public Cloud"]
    AWX -.->|"Day-2 Config"| TARGETS
```

---

## 3. Repository Structure

```text
infra-management-tool/
├── docker-compose.yml              # PostgreSQL, Redis, API, Web UI
├── .env.example                    # Mode toggles (mock/live) for GitLab, AWX, LDAP/SAML, Proxmox, AWS
├── backend/
│   ├── src/
│   │   ├── main.ts
│   │   ├── config/env.ts
│   │   ├── auth/                   # RBAC middleware, SAML/LDAP group-to-role mapper
│   │   ├── catalog/                # Blueprints (Proxmox VM, AWS EC2 App Stack, K8s Node)
│   │   ├── quotas/                 # Team/project vCPU, RAM, disk, VM count enforcement
│   │   ├── approvals/              # Policy rules (auto-approve vs manual approval)
│   │   ├── terraform/              # HCL template generator (Proxmox & AWS)
│   │   ├── integrations/
│   │   │   ├── gitlab.client.ts    # Live GitLab CI API + deterministic mock simulator
│   │   │   └── awx.client.ts       # Live AWX Job Template API + deterministic mock simulator
│   │   ├── jobs/                   # BullMQ provisioning state machine worker
│   │   ├── persistence/            # Postgres schema & repositories
│   │   └── api/                    # REST routes (/catalog, /requests, /approvals, /quotas, /resources)
│   └── test/                       # Unit & workflow integration tests
├── frontend/
│   ├── src/
│   │   ├── pages/
│   │   │   ├── CatalogPage.tsx     # Browse blueprints & submit dynamic request forms
│   │   │   ├── RequestsPage.tsx    # Live state timeline, HCL preview, GitLab/AWX job logs
│   │   │   ├── ApprovalsPage.tsx   # Approver queue (Approve / Reject with reason)
│   │   │   └── QuotasPage.tsx      # Team quota utilization bars & RBAC role info
│   │   └── api/client.ts
└── docs/
    ├── architecture.md
    ├── live-integrations.md        # Connecting real GitLab, AWX, LDAP/SAML, Proxmox, AWS
    └── demo.md
```

---

## 4. Request Lifecycle & State Machine

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED: Requester submits form
    SUBMITTED --> REJECTED_QUOTA: Exceeds team quota
    SUBMITTED --> PENDING_APPROVAL: Prod / High-spec policy
    SUBMITTED --> PROVISIONING: Dev / Auto-approved
    PENDING_APPROVAL --> REJECTED: Approver rejects
    PENDING_APPROVAL --> PROVISIONING: Approver approves
    PROVISIONING --> CONFIGURING: GitLab Terraform pipeline succeeded
    PROVISIONING --> FAILED: Pipeline error
    CONFIGURING --> COMPLETED: AWX post-config job succeeded
    CONFIGURING --> FAILED: AWX error
    COMPLETED --> DESTROYED: Day-2 Destroy action
```

---

## 5. Phased Implementation Plan

### Phase 1: Infrastructure, DB Schema & Auth/RBAC (~2 hrs)

- Set up `docker-compose.yml` (PostgreSQL, Redis, backend, frontend).
- Create PostgreSQL tables: `teams`, `quotas`, `catalog_blueprints`, `infra_requests`, `request_events`, `provisioned_resources`.
- Implement SAML/LDAP group-to-role mapping (`infra-admins` → `admin`, `infra-approvers` → `approver`, `developers` → `requester`) with a clean demo header/login switcher in `mock` mode and standard LDAP/SAML config in `live` mode.

### Phase 2: Service Catalog, Quotas & Approval Policy (~2 hrs)

- Seed 3 realistic catalog blueprints:
  1. **Proxmox Standard VM** (Ubuntu/Rocky, vCPU/RAM/Disk, VLAN/Node)
  2. **AWS EC2 App Instance** (Instance type, VPC/Subnet, EBS size, Environment)
  3. **Multi-Tier Web + DB Stack** (Proxmox or AWS, triggers manual approval)
- Implement **Quota Engine**: atomic check & reservation (`used_vcpu + req_vcpu <= max_vcpu`, same for RAM, disk, VM count); release quota on rejection or destroy.
- Implement **Approval Policy**: auto-approve `dev` requests within threshold; require `approver`/`admin` sign-off for `prod` or high-resource requests.

### Phase 3: Terraform/HCL Generator + GitLab & AWX Orchestrator (~2.5–3 hrs)

- Build `TerraformGenerator` producing valid, readable HCL (`main.tf` + `variables.tf` + `terraform.tfvars.json`) for Proxmox (`telmate/proxmox` or `bpg/proxmox`) and AWS (`hashicorp/aws`).
- Build `GitLabClient` (`mock` + `live` pipeline trigger & status polling) and `AwxClient` (`mock` + `live` job template launch & status polling).
- Wire BullMQ worker to advance request state (`PROVISIONING` → `CONFIGURING` → `COMPLETED`), persist step logs/events, and support **Day-2 Destroy** (releases quota + marks resource `DESTROYED`).

### Phase 4: React + TypeScript Portal (~2.5–3 hrs)

- **Service Catalog:** Cards + dynamic form with live quota impact preview.
- **Requests & Timeline:** Step-by-step status tracker, generated HCL code viewer, GitLab/AWX execution log viewer, and Day-2 Destroy button.
- **Approvals Queue:** Pending requests table with Approve/Reject actions (RBAC-guarded).
- **Quotas & RBAC:** Visual progress bars per team + active user/role badge.

### Phase 5: Tests, Docs & Demo Packaging (~1.5–2 hrs)

- Integration tests covering: RBAC enforcement, quota exhaustion rejection, approval gate -> HCL generation -> GitLab/AWX state completion, and Day-2 destroy quota release.
- Write `README.md`, `docs/architecture.md`, `docs/live-integrations.md`, and `docs/demo.md`.

---

## 6. Evaluation & Demo Walkthrough

1. **Start stack:** `docker compose up -d --build`
2. **Demo RBAC & Quotas:** Log in as `requester` (`developers` group) → view team quota.
3. **Auto-Approved Dev Request:** Request a small `dev` Proxmox VM → inspect generated HCL → watch state transition `PROVISIONING` → `CONFIGURING` → `COMPLETED`.
4. **Approval Workflow:** Request a `prod` AWS stack → enters `PENDING_APPROVAL` → switch to `approver` (`infra-approvers`) → Approve → watch pipeline complete and quota update.
5. **Quota Enforcement:** Submit a request exceeding remaining vCPUs → blocked with clear quota error.
6. **Day-2 Destroy:** Destroy a completed resource → state becomes `DESTROYED` and quota is reclaimed.
