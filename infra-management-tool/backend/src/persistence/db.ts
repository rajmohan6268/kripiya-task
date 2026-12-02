import { Pool } from 'pg';
import { hashPassword } from '../auth/password';

export function createDbPool(databaseUrl: string): Pool {
  const needsSsl = databaseUrl.includes('render.com') || databaseUrl.includes('sslmode=require');
  return new Pool({
    connectionString: databaseUrl,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
}

export async function runMigrationsAndSeed(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_quotas (
      team_id VARCHAR(64) PRIMARY KEY,
      team_name VARCHAR(128) NOT NULL,
      max_vms INTEGER NOT NULL,
      used_vms INTEGER NOT NULL DEFAULT 0,
      max_vcpu INTEGER NOT NULL,
      used_vcpu INTEGER NOT NULL DEFAULT 0,
      max_ram_gb INTEGER NOT NULL,
      used_ram_gb INTEGER NOT NULL DEFAULT 0,
      max_disk_gb INTEGER NOT NULL,
      used_disk_gb INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS catalog_blueprints (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(128) NOT NULL,
      target VARCHAR(32) NOT NULL,
      description TEXT NOT NULL,
      default_vcpu INTEGER NOT NULL,
      default_ram_gb INTEGER NOT NULL,
      default_disk_gb INTEGER NOT NULL,
      os_options JSONB NOT NULL,
      requires_approval_in_prod BOOLEAN NOT NULL DEFAULT TRUE
    );

    CREATE TABLE IF NOT EXISTS infra_requests (
      id SERIAL PRIMARY KEY,
      blueprint_id VARCHAR(64) NOT NULL REFERENCES catalog_blueprints(id),
      team_id VARCHAR(64) NOT NULL REFERENCES team_quotas(team_id),
      requester_id VARCHAR(128) NOT NULL,
      requester_email VARCHAR(128) NOT NULL,
      vm_name VARCHAR(128) NOT NULL,
      environment VARCHAR(16) NOT NULL,
      target VARCHAR(32) NOT NULL,
      vcpu INTEGER NOT NULL,
      ram_gb INTEGER NOT NULL,
      disk_gb INTEGER NOT NULL,
      os VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL,
      approver_id VARCHAR(128),
      rejection_reason TEXT,
      generated_hcl TEXT,
      gitlab_pipeline_id VARCHAR(64),
      gitlab_pipeline_url TEXT,
      awx_job_id VARCHAR(64),
      awx_job_url TEXT,
      provisioned_ip VARCHAR(64),
      lease_hours INTEGER,
      expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE infra_requests ADD COLUMN IF NOT EXISTS lease_hours INTEGER;
    ALTER TABLE infra_requests ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS request_events (
      id SERIAL PRIMARY KEY,
      request_id INTEGER NOT NULL REFERENCES infra_requests(id) ON DELETE CASCADE,
      stage VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS portal_users (
      id VARCHAR(64) PRIMARY KEY,
      username VARCHAR(64) UNIQUE NOT NULL,
      name VARCHAR(128) NOT NULL,
      email VARCHAR(128) UNIQUE NOT NULL,
      team_id VARCHAR(64) NOT NULL REFERENCES team_quotas(team_id),
      groups JSONB NOT NULL,
      role VARCHAR(32) NOT NULL,
      password TEXT NOT NULL DEFAULT 'password123',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE portal_users ALTER COLUMN password TYPE TEXT;

    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      actor_id VARCHAR(64) NOT NULL,
      actor_email VARCHAR(128) NOT NULL,
      actor_role VARCHAR(32) NOT NULL,
      action VARCHAR(64) NOT NULL,
      resource_type VARCHAR(64) NOT NULL,
      resource_id VARCHAR(64) NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS approval_policies (
      id SERIAL PRIMARY KEY,
      name VARCHAR(128) NOT NULL,
      environment VARCHAR(16) NOT NULL UNIQUE,
      mode VARCHAR(32) NOT NULL,
      max_auto_vcpu INTEGER NOT NULL DEFAULT 4,
      max_auto_ram_gb INTEGER NOT NULL DEFAULT 8,
      approver_role VARCHAR(32) NOT NULL DEFAULT 'approver',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    INSERT INTO team_quotas (team_id, team_name, max_vms, max_vcpu, max_ram_gb, max_disk_gb)
    VALUES
      ('platform-dev', 'Platform Engineering', 6, 24, 64, 500),
      ('core-prod', 'Core Production', 10, 48, 128, 1000)
    ON CONFLICT (team_id) DO NOTHING;
  `);

  await pool.query(
    `
    INSERT INTO portal_users (id, username, name, email, team_id, groups, role, password)
    VALUES
      (
        'u-rajmohan',
        'rajmohan',
        'Rajmohan (Requester)',
        'rajmohan@example.com',
        'platform-dev',
        '["cn=developers,ou=groups,dc=example,dc=com"]'::jsonb,
        'requester',
        $1
      ),
      (
        'u-ananya',
        'ananya',
        'Ananya (Approver)',
        'ananya@example.com',
        'platform-dev',
        '["cn=infra-approvers,ou=groups,dc=example,dc=com","cn=developers,ou=groups,dc=example,dc=com"]'::jsonb,
        'approver',
        $1
      ),
      (
        'u-vikram',
        'vikram',
        'Vikram (Admin)',
        'vikram@example.com',
        'platform-dev',
        '["cn=infra-admins,ou=groups,dc=example,dc=com"]'::jsonb,
        'admin',
        $1
      )
    ON CONFLICT (id) DO NOTHING;
  `,
    [hashPassword('password123')],
  );

  // Upgrade any legacy unhashed passwords from earlier prototype runs
  const legacyRows = await pool.query<{ id: string; password: string }>(
    `SELECT id, password FROM portal_users WHERE POSITION(':' IN password) = 0`,
  );
  for (const row of legacyRows.rows) {
    await pool.query(`UPDATE portal_users SET password = $2 WHERE id = $1`, [
      row.id,
      hashPassword(row.password),
    ]);
  }

  await pool.query(`

    INSERT INTO catalog_blueprints (
      id, name, target, description, default_vcpu, default_ram_gb, default_disk_gb, os_options, requires_approval_in_prod
    )
    VALUES
      (
        'proxmox-vm',
        'Proxmox VE Standard VM',
        'proxmox',
        'Provisions an isolated KVM virtual machine on Proxmox VE with Terraform and configures base SSH/monitoring via AWX.',
        2, 4, 40,
        '["Ubuntu 24.04 LTS", "Rocky Linux 9.4", "Debian 12"]'::jsonb,
        TRUE
      ),
      (
        'aws-ec2-app',
        'Public Cloud EC2 Instance',
        'aws',
        'Provisions an AWS EC2 instance in your target VPC subnet via GitLab Terraform CI and applies CIS hardening via AWX.',
        4, 8, 80,
        '["Amazon Linux 2023", "Ubuntu 24.04 LTS"]'::jsonb,
        TRUE
      ),
      (
        'proxmox-app-stack',
        'Proxmox App + DB Stack',
        'proxmox',
        'Provisions a higher-capacity application + database VM pair on Proxmox VE. Always requires approver sign-off in prod.',
        8, 16, 160,
        '["Ubuntu 24.04 LTS", "Rocky Linux 9.4"]'::jsonb,
        TRUE
      )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO approval_policies (name, environment, mode, max_auto_vcpu, max_auto_ram_gb, approver_role, enabled)
    VALUES
      ('Dev Sandbox Auto-Approval', 'dev', 'threshold', 4, 8, 'approver', TRUE),
      ('Staging Threshold Gate', 'staging', 'threshold', 4, 8, 'approver', TRUE),
      ('Production Strict Approval', 'prod', 'manual', 0, 0, 'approver', TRUE)
    ON CONFLICT (environment) DO NOTHING;
  `);
}
