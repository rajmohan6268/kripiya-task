# Infrastructure Management Tool — Self-Service Portal

A self-service infrastructure provisioning portal (similar to VMware vRealize Automation / Aria) for **Proxmox VE** and **public cloud (AWS)**, built with **React + TypeScript**, **Node.js + TypeScript (Fastify)**, **PostgreSQL**, **Redis + BullMQ**, **Terraform/HCL generation**, **GitLab CI**, and **AWX**.

---

## Submission Deliverables

| Deliverable | Location |
| :--- | :--- |
| **Source Code & Tests** | `backend/`, `frontend/` |
| **Architecture Diagram & Design** | [docs/architecture.md](docs/architecture.md) |
| **Live Integrations Setup** | [docs/live-integrations.md](docs/live-integrations.md) |
| **Setup & Demo Instructions** | This [README.md](README.md) |

---

## Quickstart (Reviewer Step-by-Step)

### 1. Run Backend Typecheck & Unit Tests
```bash
cd backend
npm install
npm run lint
npm test
```

### 2. Start the Full Stack (PostgreSQL, Redis, Fastify API, React UI)
```bash
cd ..
cp .env.example .env
docker compose up -d --build
```
- **Web Portal:** `http://localhost:5173`
- **Backend API:** `http://localhost:3200`

### 3. Demo Walkthrough in the Portal (`http://localhost:5173`)
1. **Service Catalog & Auto-Approved Dev Provisioning:**
   - Keep persona as **Rajmohan (`developers → requester`)**.
   - Select **Proxmox VE Standard VM**, keep environment `dev` (`2 vCPU, 4 GB RAM`), and click **Generate HCL & Submit Request**.
   - Watch the request transition `PROVISIONING` → `CONFIGURING` → `COMPLETED` and inspect the generated Terraform HCL and execution timeline.
2. **Approval Workflow (`PENDING_APPROVAL` → `Approve`):**
   - Submit a **Public Cloud EC2 Instance** with environment `prod`.
   - It pauses in `PENDING_APPROVAL`.
   - Switch the top-right persona dropdown to **Ananya (`infra-approvers → approver`)**, open **Approvals**, and click **Approve**.
3. **Quota Enforcement:**
   - Open **Quotas & RBAC** to view live `vCPU`, `RAM`, `Disk`, and `VM` usage bars.
   - Try submitting a request that exceeds remaining team quota—the API rejects it with `409 QuotaExceeded`.
4. **Day-2 Destroy:**
   - On any `COMPLETED` request, click **Destroy** to trigger the Terraform destroy pipeline and reclaim team quota.
