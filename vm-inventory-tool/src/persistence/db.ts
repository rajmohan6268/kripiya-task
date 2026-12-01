import { Pool } from 'pg';

export function createDbPool(databaseUrl: string): Pool {
  return new Pool({ connectionString: databaseUrl });
}

export async function runMigrations(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sync_runs (
      id SERIAL PRIMARY KEY,
      provider VARCHAR(32) NOT NULL,
      mode VARCHAR(16) NOT NULL,
      status VARCHAR(32) NOT NULL,
      created_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      decommissioned_count INTEGER NOT NULL DEFAULT 0,
      unchanged_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS vm_snapshots (
      provider VARCHAR(32) NOT NULL,
      external_id VARCHAR(255) NOT NULL,
      hostname VARCHAR(255) NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      raw_payload JSONB NOT NULL,
      normalized_payload JSONB NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (provider, external_id)
    );

    CREATE TABLE IF NOT EXISTS drift_orphan_reports (
      id SERIAL PRIMARY KEY,
      run_id INTEGER REFERENCES sync_runs(id) ON DELETE CASCADE,
      report_type VARCHAR(32) NOT NULL,
      provider VARCHAR(32) NOT NULL,
      external_id VARCHAR(255),
      vm_name VARCHAR(255) NOT NULL,
      details JSONB NOT NULL,
      detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
