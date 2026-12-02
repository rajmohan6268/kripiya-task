import { Pool } from "pg";
import { ApprovalMode, ApprovalPolicy } from "../approvals/policy";

export interface CatalogBlueprint {
  id: string;
  name: string;
  target: string;
  description: string;
  default_vcpu: number;
  default_ram_gb: number;
  default_disk_gb: number;
  os_options: string[];
  requires_approval_in_prod: boolean;
}

export interface InfraRequest {
  id: number;
  blueprint_id: string;
  team_id: string;
  requester_id: string;
  requester_email: string;
  vm_name: string;
  environment: string;
  target: string;
  vcpu: number;
  ram_gb: number;
  disk_gb: number;
  os: string;
  status: string;
  approver_id: string | null;
  rejection_reason: string | null;
  generated_hcl: string | null;
  gitlab_pipeline_id: string | null;
  gitlab_pipeline_url: string | null;
  awx_job_id: string | null;
  awx_job_url: string | null;
  provisioned_ip: string | null;
  lease_hours: number | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RequestEvent {
  id: number;
  request_id: number;
  stage: string;
  status: string;
  message: string;
  created_at: string;
}

export class RequestRepository {
  constructor(private readonly pool: Pool) {}

  async listBlueprints(): Promise<CatalogBlueprint[]> {
    const res = await this.pool.query<CatalogBlueprint>(
      "SELECT * FROM catalog_blueprints ORDER BY id",
    );
    return res.rows;
  }

  async getBlueprint(id: string): Promise<CatalogBlueprint | null> {
    const res = await this.pool.query<CatalogBlueprint>(
      "SELECT * FROM catalog_blueprints WHERE id = $1",
      [id],
    );
    return res.rows[0] ?? null;
  }

  async createRequest(input: {
    blueprintId: string;
    teamId: string;
    requesterId: string;
    requesterEmail: string;
    vmName: string;
    environment: string;
    target: string;
    vcpu: number;
    ramGb: number;
    diskGb: number;
    os: string;
    status: string;
    generatedHcl: string;
    leaseHours: number | null;
    expiresAt: Date | null;
  }): Promise<InfraRequest> {
    const res = await this.pool.query<InfraRequest>(
      `INSERT INTO infra_requests (
        blueprint_id, team_id, requester_id, requester_email,
        vm_name, environment, target, vcpu, ram_gb, disk_gb, os, status, generated_hcl,
        lease_hours, expires_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      RETURNING *`,
      [
        input.blueprintId,
        input.teamId,
        input.requesterId,
        input.requesterEmail,
        input.vmName,
        input.environment,
        input.target,
        input.vcpu,
        input.ramGb,
        input.diskGb,
        input.os,
        input.status,
        input.generatedHcl,
        input.leaseHours,
        input.expiresAt,
      ],
    );
    return res.rows[0];
  }

  async getRequest(id: number): Promise<InfraRequest | null> {
    const res = await this.pool.query<InfraRequest>(
      "SELECT * FROM infra_requests WHERE id = $1",
      [id],
    );
    return res.rows[0] ?? null;
  }

  async listRequests(
    limit = 25,
    offset = 0,
  ): Promise<{ requests: InfraRequest[]; total: number }> {
    const [rowsRes, countRes] = await Promise.all([
      this.pool.query<InfraRequest>(
        "SELECT * FROM infra_requests ORDER BY created_at DESC LIMIT $1 OFFSET $2",
        [limit, offset],
      ),
      this.pool.query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM infra_requests",
      ),
    ]);
    return {
      requests: rowsRes.rows,
      total: Number(countRes.rows[0]?.count ?? 0),
    };
  }

  async listExpiredActiveRequests(): Promise<InfraRequest[]> {
    const res = await this.pool.query<InfraRequest>(
      `SELECT * FROM infra_requests
       WHERE status = 'COMPLETED'
         AND expires_at IS NOT NULL
         AND expires_at <= NOW()`,
    );
    return res.rows;
  }

  async renewLease(
    id: number,
    additionalHours: number,
  ): Promise<InfraRequest | null> {
    const newExpiry = new Date(Date.now() + additionalHours * 3600 * 1000);
    const res = await this.pool.query<InfraRequest>(
      `UPDATE infra_requests
       SET expires_at = GREATEST(COALESCE(expires_at, NOW()), NOW()) + ($2 || ' hours')::interval,
           lease_hours = COALESCE(lease_hours, 0) + $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, additionalHours],
    );
    void newExpiry;
    return res.rows[0] ?? null;
  }

  async recordAuditLog(entry: {
    actorId: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO audit_logs (actor_id, actor_email, actor_role, action, resource_type, resource_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        entry.actorId,
        entry.actorEmail,
        entry.actorRole,
        entry.action,
        entry.resourceType,
        entry.resourceId,
        JSON.stringify(entry.metadata ?? {}),
      ],
    );
  }

  async listAuditLogs(limit = 50) {
    const res = await this.pool.query(
      `SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return res.rows;
  }

  async listApprovalPolicies(): Promise<ApprovalPolicy[]> {
    const res = await this.pool.query<ApprovalPolicy>(
      `SELECT * FROM approval_policies ORDER BY id ASC`,
    );
    return res.rows;
  }

  async getApprovalPolicyByEnvironment(
    environment: string,
  ): Promise<ApprovalPolicy | null> {
    const res = await this.pool.query<ApprovalPolicy>(
      `SELECT * FROM approval_policies WHERE environment = $1 LIMIT 1`,
      [environment.toLowerCase()],
    );
    return res.rows[0] ?? null;
  }

  async updateApprovalPolicy(
    id: number,
    patch: Partial<{
      mode: ApprovalMode;
      max_auto_vcpu: number;
      max_auto_ram_gb: number;
      enabled: boolean;
    }>,
  ): Promise<ApprovalPolicy | null> {
    const existingRes = await this.pool.query<ApprovalPolicy>(
      `SELECT * FROM approval_policies WHERE id = $1`,
      [id],
    );
    const existing = existingRes.rows[0];
    if (!existing) return null;

    const res = await this.pool.query<ApprovalPolicy>(
      `UPDATE approval_policies
       SET mode = $2,
           max_auto_vcpu = $3,
           max_auto_ram_gb = $4,
           enabled = $5,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.mode ?? existing.mode,
        patch.max_auto_vcpu ?? existing.max_auto_vcpu,
        patch.max_auto_ram_gb ?? existing.max_auto_ram_gb,
        patch.enabled ?? existing.enabled,
      ],
    );
    return res.rows[0] ?? null;
  }

  async listEvents(requestId: number): Promise<RequestEvent[]> {
    const res = await this.pool.query<RequestEvent>(
      "SELECT * FROM request_events WHERE request_id = $1 ORDER BY id ASC",
      [requestId],
    );
    return res.rows;
  }

  async addEvent(
    requestId: number,
    stage: string,
    status: string,
    message: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO request_events (request_id, stage, status, message) VALUES ($1, $2, $3, $4)`,
      [requestId, stage, status, message],
    );
  }

  async updateStatus(
    requestId: number,
    fields: Partial<{
      status: string;
      approver_id: string | null;
      rejection_reason: string | null;
      gitlab_pipeline_id: string;
      gitlab_pipeline_url: string;
      awx_job_id: string;
      awx_job_url: string;
      provisioned_ip: string;
    }>,
  ): Promise<void> {
    const keys = Object.keys(fields) as Array<keyof typeof fields>;
    if (keys.length === 0) return;

    const sets = keys.map((k, idx) => `${k} = $${idx + 2}`);
    const values = keys.map((k) => fields[k]);
    await this.pool.query(
      `UPDATE infra_requests SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $1`,
      [requestId, ...values],
    );
  }
}
