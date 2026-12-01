import { Pool } from 'pg';
import { NormalizedVM, ProviderName } from '../domain/normalized-vm';

export interface SyncRunCounts {
  created: number;
  updated: number;
  decommissioned: number;
  unchanged: number;
}

export interface DriftOrphanFinding {
  reportType: 'drift' | 'orphan' | 'missing_owner';
  provider: string;
  externalId: string | null;
  vmName: string;
  details: Record<string, unknown>;
}

export class InventoryRepository {
  constructor(private readonly pool: Pool) {}

  async createSyncRun(provider: ProviderName, mode: 'mock' | 'live'): Promise<number> {
    const res = await this.pool.query<{ id: number }>(
      `INSERT INTO sync_runs (provider, mode, status) VALUES ($1, $2, 'running') RETURNING id`,
      [provider, mode],
    );
    return res.rows[0].id;
  }

  async completeSyncRun(runId: number, counts: SyncRunCounts): Promise<void> {
    await this.pool.query(
      `UPDATE sync_runs
       SET status = 'completed',
           created_count = $2,
           updated_count = $3,
           decommissioned_count = $4,
           unchanged_count = $5,
           finished_at = NOW()
       WHERE id = $1`,
      [runId, counts.created, counts.updated, counts.decommissioned, counts.unchanged],
    );
  }

  async failSyncRun(runId: number, errorMessage: string): Promise<void> {
    await this.pool.query(
      `UPDATE sync_runs SET status = 'failed', error_message = $2, finished_at = NOW() WHERE id = $1`,
      [runId, errorMessage],
    );
  }

  async upsertSnapshot(
    raw: Record<string, unknown>,
    normalized: NormalizedVM,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO vm_snapshots (
        provider, external_id, hostname, checksum, raw_payload, normalized_payload, is_active, last_seen_at
      )
      VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, TRUE, NOW())
      ON CONFLICT (provider, external_id) DO UPDATE SET
        hostname = EXCLUDED.hostname,
        checksum = EXCLUDED.checksum,
        raw_payload = EXCLUDED.raw_payload,
        normalized_payload = EXCLUDED.normalized_payload,
        is_active = TRUE,
        last_seen_at = NOW()`,
      [
        normalized.provider,
        normalized.externalId,
        normalized.hostname,
        normalized.checksum,
        JSON.stringify(raw),
        JSON.stringify(normalized),
      ],
    );
  }

  async markMissingSnapshotsInactive(
    provider: ProviderName,
    activeExternalIds: string[],
  ): Promise<string[]> {
    const res = await this.pool.query<{ external_id: string }>(
      `UPDATE vm_snapshots
       SET is_active = FALSE
       WHERE provider = $1
         AND is_active = TRUE
         AND NOT (external_id = ANY($2::text[]))
       RETURNING external_id`,
      [provider, activeExternalIds],
    );
    return res.rows.map((r) => r.external_id);
  }

  async replaceFindingsForRun(runId: number, findings: DriftOrphanFinding[]): Promise<void> {
    if (findings.length === 0) return;

    for (const f of findings) {
      await this.pool.query(
        `INSERT INTO drift_orphan_reports (run_id, report_type, provider, external_id, vm_name, details)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [runId, f.reportType, f.provider, f.externalId, f.vmName, JSON.stringify(f.details)],
      );
    }
  }

  async getRecentSyncRuns(limit = 20) {
    const res = await this.pool.query(
      `SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT $1`,
      [limit],
    );
    return res.rows;
  }

  async getReportsByType(reportTypes: Array<'drift' | 'orphan' | 'missing_owner'>, limit = 50) {
    const res = await this.pool.query(
      `SELECT * FROM drift_orphan_reports
       WHERE report_type = ANY($1::text[])
       ORDER BY detected_at DESC
       LIMIT $2`,
      [reportTypes, limit],
    );
    return res.rows;
  }

  async getActiveSnapshots() {
    const res = await this.pool.query(
      `SELECT provider, external_id, hostname, checksum, normalized_payload, last_seen_at
       FROM vm_snapshots
       WHERE is_active = TRUE
       ORDER BY provider, hostname`,
    );
    return res.rows;
  }
}
