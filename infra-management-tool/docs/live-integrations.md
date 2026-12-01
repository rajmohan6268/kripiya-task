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

In `mock` mode, the portal maps LDAP-style group DNs (`cn=developers,...`, `cn=infra-approvers,...`, `cn=infra-admins,...`) via `mapGroupsToRole()` in `backend/src/auth/rbac.ts`. To connect a live LDAP directory or SAML IdP (e.g., Keycloak / OpenLDAP), set `AUTH_MODE=ldap` and configure `LDAP_URL`, `LDAP_BIND_DN`, `LDAP_BIND_PASSWORD`, and `LDAP_BASE_DN` in `.env`.
