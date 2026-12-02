import { Pool } from "pg";

export interface QuotaCheckInput {
  teamId: string;
  vcpu: number;
  ramGb: number;
  diskGb: number;
}

export interface TeamQuota {
  team_id: string;
  team_name: string;
  max_vms: number;
  used_vms: number;
  max_vcpu: number;
  used_vcpu: number;
  max_ram_gb: number;
  used_ram_gb: number;
  max_disk_gb: number;
  used_disk_gb: number;
}

export class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export class QuotaService {
  constructor(private readonly pool: Pool) {}

  async listQuotas(): Promise<TeamQuota[]> {
    const res = await this.pool.query<TeamQuota>(
      "SELECT * FROM team_quotas ORDER BY team_id",
    );
    return res.rows;
  }

  async createTeam(input: {
    team_id: string;
    team_name: string;
    max_vms: number;
    max_vcpu: number;
    max_ram_gb: number;
    max_disk_gb: number;
  }): Promise<TeamQuota> {
    const res = await this.pool.query<TeamQuota>(
      `INSERT INTO team_quotas (team_id, team_name, max_vms, max_vcpu, max_ram_gb, max_disk_gb)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        input.team_id.trim().toLowerCase(),
        input.team_name.trim(),
        input.max_vms,
        input.max_vcpu,
        input.max_ram_gb,
        input.max_disk_gb,
      ],
    );
    return res.rows[0];
  }

  async updateQuota(
    teamId: string,
    patch: Partial<{
      team_name: string;
      max_vms: number;
      max_vcpu: number;
      max_ram_gb: number;
      max_disk_gb: number;
    }>,
  ): Promise<TeamQuota | null> {
    const existingRes = await this.pool.query<TeamQuota>(
      "SELECT * FROM team_quotas WHERE team_id = $1",
      [teamId],
    );
    const existing = existingRes.rows[0];
    if (!existing) return null;

    const nextName = patch.team_name?.trim() || existing.team_name;
    const nextVms = patch.max_vms ?? existing.max_vms;
    const nextVcpu = patch.max_vcpu ?? existing.max_vcpu;
    const nextRam = patch.max_ram_gb ?? existing.max_ram_gb;
    const nextDisk = patch.max_disk_gb ?? existing.max_disk_gb;

    if (
      nextVms < existing.used_vms ||
      nextVcpu < existing.used_vcpu ||
      nextRam < existing.used_ram_gb ||
      nextDisk < existing.used_disk_gb
    ) {
      throw new QuotaExceededError(
        "New quota limit cannot be lower than current usage",
      );
    }

    const res = await this.pool.query<TeamQuota>(
      `UPDATE team_quotas
       SET team_name = $2, max_vms = $3, max_vcpu = $4, max_ram_gb = $5, max_disk_gb = $6
       WHERE team_id = $1
       RETURNING *`,
      [teamId, nextName, nextVms, nextVcpu, nextRam, nextDisk],
    );
    return res.rows[0] ?? null;
  }

  async deleteTeam(
    teamId: string,
  ): Promise<"deleted" | "not_found" | "in_use"> {
    const existing = await this.pool.query(
      "SELECT 1 FROM team_quotas WHERE team_id = $1",
      [teamId],
    );
    if (existing.rows.length === 0) return "not_found";

    const [usersRef, reqsRef] = await Promise.all([
      this.pool.query("SELECT 1 FROM portal_users WHERE team_id = $1 LIMIT 1", [
        teamId,
      ]),
      this.pool.query(
        "SELECT 1 FROM infra_requests WHERE team_id = $1 LIMIT 1",
        [teamId],
      ),
    ]);
    if (usersRef.rows.length > 0 || reqsRef.rows.length > 0) {
      return "in_use";
    }

    await this.pool.query("DELETE FROM team_quotas WHERE team_id = $1", [
      teamId,
    ]);
    return "deleted";
  }

  /**
   * Atomically checks team limits and reserves quota for a new request.
   */
  async checkAndReserve(input: QuotaCheckInput): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const res = await client.query<TeamQuota>(
        "SELECT * FROM team_quotas WHERE team_id = $1 FOR UPDATE",
        [input.teamId],
      );
      if (res.rows.length === 0) {
        throw new Error(`Unknown team_id: ${input.teamId}`);
      }
      const q = res.rows[0];

      if (q.used_vms + 1 > q.max_vms) {
        throw new QuotaExceededError(
          `VM count quota exceeded (${q.used_vms}/${q.max_vms})`,
        );
      }
      if (q.used_vcpu + input.vcpu > q.max_vcpu) {
        throw new QuotaExceededError(
          `vCPU quota exceeded: requested ${input.vcpu}, available ${q.max_vcpu - q.used_vcpu}`,
        );
      }
      if (q.used_ram_gb + input.ramGb > q.max_ram_gb) {
        throw new QuotaExceededError(
          `RAM quota exceeded: requested ${input.ramGb} GB, available ${q.max_ram_gb - q.used_ram_gb} GB`,
        );
      }
      if (q.used_disk_gb + input.diskGb > q.max_disk_gb) {
        throw new QuotaExceededError(
          `Disk quota exceeded: requested ${input.diskGb} GB, available ${q.max_disk_gb - q.used_disk_gb} GB`,
        );
      }

      await client.query(
        `UPDATE team_quotas
         SET used_vms = used_vms + 1,
             used_vcpu = used_vcpu + $2,
             used_ram_gb = used_ram_gb + $3,
             used_disk_gb = used_disk_gb + $4
         WHERE team_id = $1`,
        [input.teamId, input.vcpu, input.ramGb, input.diskGb],
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async release(input: QuotaCheckInput): Promise<void> {
    await this.pool.query(
      `UPDATE team_quotas
       SET used_vms = GREATEST(0, used_vms - 1),
           used_vcpu = GREATEST(0, used_vcpu - $2),
           used_ram_gb = GREATEST(0, used_ram_gb - $3),
           used_disk_gb = GREATEST(0, used_disk_gb - $4)
       WHERE team_id = $1`,
      [input.teamId, input.vcpu, input.ramGb, input.diskGb],
    );
  }
}
