import { FastifyReply, FastifyRequest } from 'fastify';

export type Role = 'requester' | 'approver' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  teamId: string;
  groups: string[];
  role: Role;
  authSource: 'saml-mock' | 'ldap';
}

export const DEMO_USERS: Record<string, Omit<AuthUser, 'role' | 'authSource'>> = {
  requester: {
    id: 'u-rajmohan',
    name: 'Rajmohan (Requester)',
    email: 'rajmohan@example.com',
    teamId: 'platform-dev',
    groups: ['cn=developers,ou=groups,dc=example,dc=com'],
  },
  approver: {
    id: 'u-ananya',
    name: 'Ananya (Approver)',
    email: 'ananya@example.com',
    teamId: 'platform-dev',
    groups: ['cn=infra-approvers,ou=groups,dc=example,dc=com', 'cn=developers,ou=groups,dc=example,dc=com'],
  },
  admin: {
    id: 'u-vikram',
    name: 'Vikram (Admin)',
    email: 'vikram@example.com',
    teamId: 'platform-dev',
    groups: ['cn=infra-admins,ou=groups,dc=example,dc=com'],
  },
};

/**
 * Maps SAML Assertion / LDAP Distinguished Name groups to portal RBAC roles.
 */
export function mapGroupsToRole(groups: string[]): Role {
  const joined = groups.join(' ').toLowerCase();
  if (joined.includes('infra-admins') || joined.includes('admins')) return 'admin';
  if (joined.includes('infra-approvers') || joined.includes('approvers')) return 'approver';
  return 'requester';
}

export function resolveAuthUser(req: FastifyRequest): AuthUser {
  const demoPersona = String(req.headers['x-demo-user'] ?? 'requester').toLowerCase();
  const base = DEMO_USERS[demoPersona] ?? DEMO_USERS.requester;
  return {
    ...base,
    role: mapGroupsToRole(base.groups),
    authSource: 'saml-mock',
  };
}

export function requireRole(allowed: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = resolveAuthUser(req);
    if (!allowed.includes(user.role)) {
      return reply.status(403).send({
        error: 'Forbidden',
        message: `Role '${user.role}' cannot perform this action. Required: ${allowed.join(' or ')}`,
      });
    }
  };
}
