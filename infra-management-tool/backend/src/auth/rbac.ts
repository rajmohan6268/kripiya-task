import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { Client as LdapClient } from 'ldapts';
import { AppConfig } from '../config/env';

export type Role = 'requester' | 'approver' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  teamId: string;
  groups: string[];
  role: Role;
  authSource: 'saml-mock' | 'saml' | 'ldap';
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
    groups: [
      'cn=infra-approvers,ou=groups,dc=example,dc=com',
      'cn=developers,ou=groups,dc=example,dc=com',
    ],
  },
  admin: {
    id: 'u-vikram',
    name: 'Vikram (Admin)',
    email: 'vikram@example.com',
    teamId: 'platform-dev',
    groups: ['cn=infra-admins,ou=groups,dc=example,dc=com'],
  },
};

const MOCK_LDAP_DIRECTORY: Record<string, { persona: keyof typeof DEMO_USERS; password: string }> = {
  rajmohan: { persona: 'requester', password: 'password123' },
  'rajmohan@example.com': { persona: 'requester', password: 'password123' },
  ananya: { persona: 'approver', password: 'password123' },
  'ananya@example.com': { persona: 'approver', password: 'password123' },
  vikram: { persona: 'admin', password: 'password123' },
  'vikram@example.com': { persona: 'admin', password: 'password123' },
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

export interface TokenPayload extends AuthUser {
  jti?: string;
  exp?: number;
}

export interface TokenDenylist {
  isRevoked(jti: string): Promise<boolean>;
  revoke(jti: string, ttlSeconds: number): Promise<void>;
}

export function signSessionToken(user: AuthUser, secret: string, ttlSeconds = 3600): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      ...user,
      jti: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    }),
  ).toString('base64url');
  const sig = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TokenPayload;
  if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return parsed;
}

/**
 * Extracts NameID and memberOf/Role AttributeValues from a SAML 2.0 XML Response,
 * enforcing optional Conditions expiry, Audience, and Signature presence.
 */
export function parseSamlAssertionXml(
  xml: string,
  options?: { requireSignature?: boolean; expectedAudience?: string },
): { email: string; groups: string[] } {
  if (options?.requireSignature && !/<(?:[a-z0-9]+:)?Signature\b/i.test(xml)) {
    throw new Error('SAML Assertion missing required XML <Signature>');
  }

  const notOnOrAfterMatch = xml.match(/NotOnOrAfter=["']([^"']+)["']/i);
  if (notOnOrAfterMatch?.[1]) {
    const expiresAt = Date.parse(notOnOrAfterMatch[1]);
    if (!Number.isNaN(expiresAt) && expiresAt <= Date.now()) {
      throw new Error('SAML Assertion has expired (NotOnOrAfter)');
    }
  }

  if (options?.expectedAudience) {
    const audMatch = xml.match(
      /<(?:[a-z0-9]+:)?Audience[^>]*>([^<]+)<\/(?:[a-z0-9]+:)?Audience>/i,
    );
    if (!audMatch || audMatch[1].trim() !== options.expectedAudience) {
      throw new Error('SAML Assertion Audience mismatch');
    }
  }

  const nameIdMatch = xml.match(/<(?:[a-z0-9]+:)?NameID[^>]*>([^<]+)<\/(?:[a-z0-9]+:)?NameID>/i);
  const email = nameIdMatch?.[1]?.trim() ?? '';
  if (!email) {
    throw new Error('SAML Assertion missing <NameID>');
  }

  const groups: string[] = [];
  const attrRegex =
    /<(?:[a-z0-9]+:)?Attribute[^>]*Name=["'](?:memberOf|Role|groups)["'][^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?Attribute>/gi;
  let attrMatch: RegExpExecArray | null;
  while ((attrMatch = attrRegex.exec(xml)) !== null) {
    const valRegex =
      /<(?:[a-z0-9]+:)?AttributeValue[^>]*>([^<]+)<\/(?:[a-z0-9]+:)?AttributeValue>/gi;
    let valMatch: RegExpExecArray | null;
    while ((valMatch = valRegex.exec(attrMatch[1])) !== null) {
      groups.push(valMatch[1].trim());
    }
  }

  return { email, groups };
}

export async function authenticateLdap(
  username: string,
  password: string,
  config: AppConfig,
): Promise<AuthUser> {
  if (config.AUTH_MODE === 'mock') {
    const entry = MOCK_LDAP_DIRECTORY[username.trim().toLowerCase()];
    if (!entry || entry.password !== password) {
      throw new Error('Invalid LDAP credentials');
    }
    const base = DEMO_USERS[entry.persona];
    return {
      ...base,
      role: mapGroupsToRole(base.groups),
      authSource: 'ldap',
    };
  }

  if (!config.LDAP_URL || !config.LDAP_BASE_DN) {
    throw new Error('LDAP live mode requires LDAP_URL and LDAP_BASE_DN');
  }

  const client = new LdapClient({ url: config.LDAP_URL });
  try {
    if (config.LDAP_BIND_DN && config.LDAP_BIND_PASSWORD) {
      await client.bind(config.LDAP_BIND_DN, config.LDAP_BIND_PASSWORD);
    }

    const cleanUser = username.replace(/[\\*()]/g, '');
    const { searchEntries } = await client.search(config.LDAP_BASE_DN, {
      scope: 'sub',
      filter: `(|(uid=${cleanUser})(mail=${cleanUser})(cn=${cleanUser}))`,
      attributes: ['dn', 'cn', 'mail', 'memberOf'],
    });

    const userEntry = searchEntries[0];
    if (!userEntry?.dn) {
      throw new Error('LDAP user not found');
    }

    await client.bind(userEntry.dn, password);
    const rawGroups = userEntry.memberOf;
    const groups = Array.isArray(rawGroups)
      ? rawGroups.map(String)
      : rawGroups
        ? [String(rawGroups)]
        : [];
    const email = String(userEntry.mail ?? `${cleanUser}@example.com`);
    const name = String(userEntry.cn ?? cleanUser);

    return {
      id: `ldap-${cleanUser}`,
      name,
      email,
      teamId: 'platform-dev',
      groups,
      role: mapGroupsToRole(groups),
      authSource: 'ldap',
    };
  } finally {
    await client.unbind().catch(() => {});
  }
}

export function resolveAuthUser(req: FastifyRequest, config: AppConfig): TokenPayload | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const verified = verifySessionToken(token, config.SESSION_SECRET);
    if (verified) return verified;
    return null;
  }

  if (config.AUTH_MODE === 'mock') {
    const demoPersona = String(req.headers['x-demo-user'] ?? 'requester').toLowerCase();
    const base = DEMO_USERS[demoPersona] ?? DEMO_USERS.requester;
    return {
      ...base,
      role: mapGroupsToRole(base.groups),
      authSource: 'saml-mock',
    };
  }

  return null;
}

export function requireAuth(config: AppConfig, denylist?: TokenDenylist) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = resolveAuthUser(req, config);
    if (!user) {
      return reply.status(401).send({
        error: 'Unauthorized',
        message: 'Valid Bearer token required (sign in via /api/auth/ldap/login or /api/auth/saml/callback)',
      });
    }
    if (user.jti && denylist && (await denylist.isRevoked(user.jti))) {
      return reply.status(401).send({
        error: 'TokenRevoked',
        message: 'Session has been logged out. Please sign in again.',
      });
    }
  };
}

export function requireRole(allowed: Role[], config: AppConfig, denylist?: TokenDenylist) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = resolveAuthUser(req, config);
    if (!user) {
      return reply.status(401).send({ error: 'Unauthorized', message: 'Authentication required' });
    }
    if (user.jti && denylist && (await denylist.isRevoked(user.jti))) {
      return reply.status(401).send({ error: 'TokenRevoked', message: 'Session has been logged out.' });
    }
    if (!allowed.includes(user.role)) {
      return reply.status(403).send({
        error: 'Forbidden',
        message: `Role '${user.role}' cannot perform this action. Required: ${allowed.join(' or ')}`,
      });
    }
  };
}
