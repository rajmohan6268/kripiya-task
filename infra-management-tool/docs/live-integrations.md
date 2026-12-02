# Live Integrations Setup Guide

All external integrations default to `mock` mode so the portal runs end-to-end with zero external dependencies. To connect real infrastructure services, update `.env` and run `docker compose up -d backend`.

---

## 1. Live GitLab CI (Terraform Runner)

1. Create a GitLab repository containing a `.gitlab-ci.yml` that accepts `TF_ACTION`, `GENERATED_HCL_B64`, and runs `terraform init` + `terraform apply -auto-approve` (or `destroy`).
2. Create a **Pipeline Trigger Token** (**Settings → CI/CD → Pipeline triggers**) and a **Project Access Token** (`api` scope).
3. Update `.env`:
   ```env
   GITLAB_MODE=live
   GITLAB_URL=https://gitlab.com
   GITLAB_PROJECT_ID=12345678
   GITLAB_TRIGGER_TOKEN=glptt-...
   GITLAB_PRIVATE_TOKEN=glpat-...
   GITLAB_REF=main
   ```

---

## 2. Live AWX / Ansible Automation Platform

1. Create a **Job Template** in AWX (e.g., `Base OS Hardening & Monitoring`) that accepts `target_host`, `vm_name`, `os_family`, and `environment` as `extra_vars`.
2. Generate an AWX OAuth2 / Personal Access Token.
3. Update `.env`:
   ```env
   AWX_MODE=live
   AWX_URL=https://awx.example.com
   AWX_TOKEN=<AWX_TOKEN>
   AWX_JOB_TEMPLATE_ID=12
   ```

---

## 3. Target Cloud & Hypervisor (Proxmox VE / AWS)

The generated HCL embeds your target endpoint/region/subnet. Update `.env`:
```env
PROXMOX_ENDPOINT=https://proxmox.lab.local:8006/api2/json
PROXMOX_NODE=pve-node-1
PROXMOX_STORAGE=local-lvm

AWS_REGION=us-east-1
AWS_SUBNET_ID=subnet-0123456789abcdef0
```
Provide `PM_API_TOKEN_ID` / `PM_API_TOKEN_SECRET` and `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` as masked CI/CD variables in your GitLab project so Terraform authenticates securely during `apply`.

---

## 4. SAML 2.0 / LDAP RBAC

1. **Generate a strong `SESSION_SECRET`** (startup refuses non-mock `AUTH_MODE` if the default secret is still set):
   ```env
   SESSION_SECRET=<32+-char-random-secret>
   ```
2. **For Live LDAP (`AUTH_MODE=ldap`):**
   ```env
   AUTH_MODE=ldap
   LDAP_URL=ldap://ldap.example.com:389
   LDAP_BIND_DN=cn=readonly,dc=example,dc=com
   LDAP_BIND_PASSWORD=<BIND_PASSWORD>
   LDAP_BASE_DN=ou=users,dc=example,dc=com
   ```
   The backend binds with `LDAP_BIND_DN`, searches `(uid|mail|cn=<username>)`, binds as the user's DN to verify password, and maps `memberOf` DNs (`infra-admins` → `admin`, `infra-approvers` → `approver`, `developers` → `requester`).
3. **For Live SAML 2.0 (`AUTH_MODE=saml`):**
   ```env
   AUTH_MODE=saml
   SAML_REQUIRE_SIGNATURE=true
   SAML_AUDIENCE=https://infra-portal.example.com
   ```
   Configure your IdP (Keycloak / Okta / Entra ID) ACS URL to `http://<portal-host>:3200/api/auth/saml/callback`.

---

## 5. Apply Changes

After updating `.env`, recreate `backend` so it loads the new environment variables:
```bash
docker compose up -d backend
```
