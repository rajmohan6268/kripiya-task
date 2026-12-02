import { Pool } from 'pg';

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
    this.name = 'QuotaExceededError';
  }
}

export class QuotaService {
  constructor(private readonly pool: Pool) {}

  async listQuotas(): Promise<TeamQuota[]> {
    const res = await this.pool.query<TeamQuota>('SELECT * FROM team_quotas ORDER BY team_id');
    return res.rows;
  }

  async updateQuota(
    teamId: string,
    patch: Partial<{ max_vms: number; max_vcpu: number; max_ram_gb: number; max_disk_gb: number }>,
  ): Promise<TeamQuota | null> {
    const existingRes = await this.pool.query<TeamQuota>(
      'SELECT * FROM team_quotas WHERE team_id = $1',
      [teamId],
    );
    const existing = existingRes.rows[0];
    if (!existing) return null;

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
      throw new QuotaExceededError('New quota limit cannot be lower than current usage');
    }

    const res = await this.pool.query<TeamQuota>(
      `UPDATE team_quotas
       SET max_vms = $2, max_vcpu = $3, max_ram_gb = $4, max_disk_gb = $5
       WHERE team_id = $1
       RETURNING *`,
      [teamId, nextVms, nextVcpu, nextRam, nextDisk],
    );
    return res.rows[0] ?? null;
  }

  /**
   * Atomically checks team limits and reserves quota for a new request.
   */
  async checkAndReserve(input: QuotaCheckInput): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query<TeamQuota>(
        'SELECT * FROM team_quotas WHERE team_id = $1 FOR UPDATE',
        [input.teamId],
      );
      if (res.rows.length === 0) {
        throw new Error(`Unknown team_id: ${input.teamId}`);
      }
      const q = res.rows[0];

      if (q.used_vms + 1 > q.max_vms) {
        throw new QuotaExceededError(`VM count quota exceeded (${q.used_vms}/${q.max_vms})`);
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
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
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
