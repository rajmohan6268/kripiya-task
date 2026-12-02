import { Pool } from 'pg';
import { hashPassword } from '../auth/password';
import { mapGroupsToRole, Role } from '../auth/rbac';

export interface PortalUser {
  id: string;
  username: string;
  name: string;
  email: string;
  team_id: string;
  groups: string[];
  role: Role;
  created_at: string;
  updated_at: string;
}

interface PortalUserRow extends PortalUser {
  password: string;
}

export function roleToDefaultGroups(role: Role): string[] {
  switch (role) {
    case 'admin':
      return ['cn=infra-admins,ou=groups,dc=example,dc=com'];
    case 'approver':
      return [
        'cn=infra-approvers,ou=groups,dc=example,dc=com',
        'cn=developers,ou=groups,dc=example,dc=com',
      ];
    default:
      return ['cn=developers,ou=groups,dc=example,dc=com'];
  }
}

export class UserRepository {
  constructor(private readonly pool: Pool) {}

  async listUsers(): Promise<PortalUser[]> {
    const res = await this.pool.query<PortalUser>(
      `SELECT id, username, name, email, team_id, groups, role, created_at, updated_at
       FROM portal_users
       ORDER BY created_at ASC`,
    );
    return res.rows;
  }

  async findForAuth(identifier: string): Promise<PortalUserRow | null> {
    const clean = identifier.trim().toLowerCase();
    const res = await this.pool.query<PortalUserRow>(
      `SELECT * FROM portal_users WHERE LOWER(username) = $1 OR LOWER(email) = $1 LIMIT 1`,
      [clean],
    );
    return res.rows[0] ?? null;
  }

  async createUser(input: {
    username: string;
    name: string;
    email: string;
    teamId: string;
    role: Role;
    groups?: string[];
    password?: string;
  }): Promise<PortalUser> {
    const id = `u-${input.username.toLowerCase().replace(/[^a-z0-9_-]/g, '')}-${Date.now().toString().slice(-4)}`;
    const groups = input.groups && input.groups.length > 0 ? input.groups : roleToDefaultGroups(input.role);
    const derivedRole = input.groups && input.groups.length > 0 ? mapGroupsToRole(groups) : input.role;

    const res = await this.pool.query<PortalUser>(
      `INSERT INTO portal_users (id, username, name, email, team_id, groups, role, password)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
       RETURNING id, username, name, email, team_id, groups, role, created_at, updated_at`,
      [
        id,
        input.username.trim().toLowerCase(),
        input.name.trim(),
        input.email.trim().toLowerCase(),
        input.teamId,
        JSON.stringify(groups),
        derivedRole,
        hashPassword(input.password ?? 'password123'),
      ],
    );
    return res.rows[0];
  }

  async updateUser(
    id: string,
    patch: Partial<{ name: string; teamId: string; role: Role; groups: string[] }>,
  ): Promise<PortalUser | null> {
    const existingRes = await this.pool.query<PortalUser>(
      `SELECT id, username, name, email, team_id, groups, role, created_at, updated_at
       FROM portal_users WHERE id = $1`,
      [id],
    );
    const existing = existingRes.rows[0];
    if (!existing) return null;

    const nextRole = patch.role ?? existing.role;
    const nextGroups = patch.groups ?? (patch.role ? roleToDefaultGroups(patch.role) : existing.groups);

    const res = await this.pool.query<PortalUser>(
      `UPDATE portal_users
       SET name = $2,
           team_id = $3,
           role = $4,
           groups = $5::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, name, email, team_id, groups, role, created_at, updated_at`,
      [id, patch.name ?? existing.name, patch.teamId ?? existing.team_id, nextRole, JSON.stringify(nextGroups)],
    );
    return res.rows[0] ?? null;
  }

  async deleteUser(id: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM portal_users WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }
}
