# Architecture & Design Justification

## System Architecture

```mermaid
flowchart TB
    UI["React + TypeScript Portal (:5173)"] -->|"REST + x-demo-user / SAML-LDAP"| API["Fastify API (:3200)"]
    API --> PG[("PostgreSQL (:5434)")]
    API --> Q["Redis / BullMQ (:6381)"]
    Q --> WRK["Provisioning Worker"]
    WRK --> HCL["Terraform HCL Generator"]
    WRK --> GL["GitLab CI Adapter (mock | live)"]
    WRK --> AWX["AWX Adapter (mock | live)"]
    WRK --> PG
```

## Why Fastify for the API Backend?

- **Clean fit for a focused orchestrator:** The backend's job is schema validation (Zod), RBAC preHandlers, atomic PostgreSQL quota transactions, and BullMQ job enqueueing—without needing NestJS's decorator/DI container boilerplate.
- **High throughput & low overhead:** Fastify's request lifecycle and JSON serialization are lightweight, keeping container builds and startup fast.
- **Explicit, readable control flow:** Routes, policy rules, and adapters stay small and directly traceable for reviewers.
