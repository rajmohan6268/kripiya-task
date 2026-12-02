import { Queue } from 'bullmq';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { evaluateApprovalPolicy } from '../approvals/policy';
import { verifyPassword } from '../auth/password';
import {
  authenticateLdap,
  mapGroupsToRole,
  parseSamlAssertionXml,
  requireAuth,
  requireRole,
  resolveAuthUser,
  signSessionToken,
  TokenDenylist,
} from '../auth/rbac';
import { AppConfig } from '../config/env';
import { ProvisionJobData } from '../jobs/orchestrator';
import { RequestRepository } from '../persistence/request.repository';
import { UserRepository } from '../persistence/user.repository';
import { QuotaExceededError, QuotaService } from '../quotas/quota.service';
import { generateTerraformHcl } from '../terraform/hcl.generator';

const createRequestSchema = z.object({
  blueprintId: z.string().min(1),
  vmName: z.string().min(2).max(64),
  environment: z.enum(['dev', 'staging', 'prod']),
  vcpu: z.coerce.number().int().min(1).max(64),
  ramGb: z.coerce.number().int().min(1).max(256),
  diskGb: z.coerce.number().int().min(10).max(2000),
  os: z.string().min(1),
  leaseHours: z.coerce.number().int().min(1).max(8760).nullable().optional(),
});

const ldapLoginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const samlCallbackSchema = z.object({
  samlResponse: z.string().min(1),
});

const createUserSchema = z.object({
  username: z.string().min(2).max(64),
  name: z.string().min(2).max(128),
  email: z.string().email(),
  teamId: z.string().min(1).default('platform-dev'),
  role: z.enum(['requester', 'approver', 'admin']),
  password: z.string().min(4).optional(),
});

const updateUserSchema = z.object({
  name: z.string().min(2).max(128).optional(),
  teamId: z.string().min(1).optional(),
  role: z.enum(['requester', 'approver', 'admin']).optional(),
});

const updatePolicySchema = z.object({
  mode: z.enum(['auto', 'threshold', 'manual']).optional(),
  max_auto_vcpu: z.coerce.number().int().min(0).max(64).optional(),
  max_auto_ram_gb: z.coerce.number().int().min(0).max(256).optional(),
  enabled: z.boolean().optional(),
});

const createTeamSchema = z.object({
  team_id: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Team ID must use lowercase letters, numbers, and hyphens only'),
  team_name: z.string().min(2).max(128),
  max_vms: z.coerce.number().int().min(1).max(500),
  max_vcpu: z.coerce.number().int().min(1).max(2000),
  max_ram_gb: z.coerce.number().int().min(1).max(8192),
  max_disk_gb: z.coerce.number().int().min(10).max(50000),
});

const updateQuotaSchema = z.object({
  team_name: z.string().min(2).max(128).optional(),
  max_vms: z.coerce.number().int().min(1).max(500).optional(),
  max_vcpu: z.coerce.number().int().min(1).max(2000).optional(),
  max_ram_gb: z.coerce.number().int().min(1).max(8192).optional(),
  max_disk_gb: z.coerce.number().int().min(10).max(50000).optional(),
});

export function registerRoutes(deps: {
  app: FastifyInstance;
  config: AppConfig;
  repository: RequestRepository;
  userRepository: UserRepository;
  quotaService: QuotaService;
  provisionQueue: Queue<ProvisionJobData>;
  denylist?: TokenDenylist;
}): void {
  const { app, config, repository, userRepository, quotaService, provisionQueue, denylist } = deps;
  const authGuard = requireAuth(config, denylist);
  const adminGuard = requireRole(['admin'], config, denylist);

  app.get('/health', async () => ({ status: 'ok', authMode: config.AUTH_MODE, timestamp: new Date().toISOString() }));

  app.post('/api/auth/ldap/login', async (req, reply) => {
    const parsed = ldapLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid credentials payload' });
    }
    try {
      if (config.AUTH_MODE === 'mock') {
        const dbUser = await userRepository.findForAuth(parsed.data.username);
        if (dbUser && verifyPassword(parsed.data.password, dbUser.password)) {
          const authUser = {
            id: dbUser.id,
            name: dbUser.name,
            email: dbUser.email,
            teamId: dbUser.team_id,
            groups: dbUser.groups,
            role: mapGroupsToRole(dbUser.groups),
            authSource: 'ldap' as const,
          };
          const token = signSessionToken(authUser, config.SESSION_SECRET);
          return { token, user: authUser };
        }
      }

      const user = await authenticateLdap(parsed.data.username, parsed.data.password, config);
      const token = signSessionToken(user, config.SESSION_SECRET);
      return { token, user };
    } catch (err) {
      return reply.status(401).send({
        error: 'Unauthorized',
        message: err instanceof Error ? err.message : 'LDAP login failed',
      });
    }
  });

  app.post('/api/auth/saml/callback', async (req, reply) => {
    const parsed = samlCallbackSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Missing samlResponse' });
    }
    try {
      const raw = parsed.data.samlResponse.trim();
      const xml = raw.startsWith('<') ? raw : Buffer.from(raw, 'base64').toString('utf8');
      const { email, groups } = parseSamlAssertionXml(xml, {
        requireSignature: config.SAML_REQUIRE_SIGNATURE,
        expectedAudience: config.SAML_AUDIENCE,
      });
      const user = {
        id: `saml-${email.split('@')[0]}`,
        name: `${email.split('@')[0]} (SAML)`,
        email,
        teamId: 'platform-dev',
        groups,
        role: mapGroupsToRole(groups),
        authSource: 'saml' as const,
      };
      const token = signSessionToken(user, config.SESSION_SECRET);
      return { token, user };
    } catch (err) {
      return reply.status(400).send({
        error: 'InvalidSamlAssertion',
        message: err instanceof Error ? err.message : 'Failed to parse SAML assertion',
      });
    }
  });

  app.post('/api/auth/logout', { preHandler: authGuard }, async (req) => {
    const user = resolveAuthUser(req, config);
    if (user?.jti && denylist) {
      const ttl = user.exp ? Math.max(60, user.exp - Math.floor(Date.now() / 1000)) : 3600;
      await denylist.revoke(user.jti, ttl);
    }
    if (user) {
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'USER_LOGOUT',
        resourceType: 'session',
        resourceId: user.jti ?? 'mock-session',
      });
    }
    return { ok: true };
  });

  app.get('/api/me', { preHandler: authGuard }, async (req) => resolveAuthUser(req, config));

  app.get('/api/catalog', { preHandler: authGuard }, async () => {
    const blueprints = await repository.listBlueprints();
    return { blueprints };
  });

  app.get('/api/quotas', { preHandler: authGuard }, async () => {
    const quotas = await quotaService.listQuotas();
    return { quotas };
  });

  app.post('/api/teams', { preHandler: adminGuard }, async (req, reply) => {
    const parsed = createTeamSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid team payload', issues: parsed.error.issues });
    }
    try {
      const team = await quotaService.createTeam(parsed.data);
      const user = resolveAuthUser(req, config)!;
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'TEAM_CREATED',
        resourceType: 'team_quota',
        resourceId: team.team_id,
        metadata: parsed.data,
      });
      return reply.status(201).send({ team });
    } catch (err) {
      return reply.status(409).send({
        error: 'TeamCreateFailed',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.delete<{ Params: { teamId: string } }>(
    '/api/teams/:teamId',
    { preHandler: adminGuard },
    async (req, reply) => {
      const result = await quotaService.deleteTeam(req.params.teamId);
      if (result === 'not_found') {
        return reply.status(404).send({ error: 'Team not found' });
      }
      if (result === 'in_use') {
        return reply.status(409).send({
          error: 'TeamInUse',
          message: 'Cannot delete team while users or infrastructure requests are assigned to it.',
        });
      }

      const user = resolveAuthUser(req, config)!;
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'TEAM_DELETED',
        resourceType: 'team_quota',
        resourceId: req.params.teamId,
      });
      return { ok: true, teamId: req.params.teamId };
    },
  );

  app.patch<{ Params: { teamId: string } }>(
    '/api/quotas/:teamId',
    { preHandler: adminGuard },
    async (req, reply) => {
      const parsed = updateQuotaSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid quota payload', issues: parsed.error.issues });
      }
      try {
        const updated = await quotaService.updateQuota(req.params.teamId, parsed.data);
        if (!updated) return reply.status(404).send({ error: 'Team quota not found' });

        const user = resolveAuthUser(req, config)!;
        await repository.recordAuditLog({
          actorId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'QUOTA_UPDATED',
          resourceType: 'team_quota',
          resourceId: req.params.teamId,
          metadata: parsed.data,
        });
        return { quota: updated };
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          return reply.status(409).send({ error: 'QuotaConflict', message: err.message });
        }
        throw err;
      }
    },
  );

  app.get('/api/users', { preHandler: adminGuard }, async () => {
    const users = await userRepository.listUsers();
    return { users };
  });

  app.post('/api/users', { preHandler: adminGuard }, async (req, reply) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid user payload', issues: parsed.error.issues });
    }
    try {
      const user = await userRepository.createUser(parsed.data);
      return reply.status(201).send({ user });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(409).send({ error: 'UserCreateFailed', message });
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/api/users/:id',
    { preHandler: adminGuard },
    async (req, reply) => {
      const parsed = updateUserSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid update payload', issues: parsed.error.issues });
      }
      const updated = await userRepository.updateUser(req.params.id, parsed.data);
      if (!updated) return reply.status(404).send({ error: 'User not found' });
      return { user: updated };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/users/:id',
    { preHandler: adminGuard },
    async (req, reply) => {
      const current = resolveAuthUser(req, config);
      if (current?.id === req.params.id) {
        return reply.status(409).send({ error: 'Cannot delete the currently signed-in admin' });
      }
      const deleted = await userRepository.deleteUser(req.params.id);
      if (!deleted) return reply.status(404).send({ error: 'User not found' });
      return { ok: true, id: req.params.id };
    },
  );

  app.get<{ Querystring: { limit?: string; offset?: string } }>(
    '/api/requests',
    { preHandler: authGuard },
    async (req) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
      const offset = Math.max(0, Number(req.query.offset ?? 0));
      return repository.listRequests(limit, offset);
    },
  );

  app.get('/api/audit-logs', { preHandler: adminGuard }, async () => {
    const logs = await repository.listAuditLogs(50);
    return { logs };
  });

  app.get('/api/approval-policies', { preHandler: authGuard }, async () => {
    const policies = await repository.listApprovalPolicies();
    return { policies };
  });

  app.patch<{ Params: { id: string } }>(
    '/api/approval-policies/:id',
    { preHandler: adminGuard },
    async (req, reply) => {
      const id = Number(req.params.id);
      const parsed = updatePolicySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid policy payload', issues: parsed.error.issues });
      }
      const updated = await repository.updateApprovalPolicy(id, parsed.data);
      if (!updated) return reply.status(404).send({ error: 'Approval policy not found' });

      const user = resolveAuthUser(req, config)!;
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'APPROVAL_POLICY_UPDATED',
        resourceType: 'approval_policy',
        resourceId: String(id),
        metadata: parsed.data,
      });

      return { policy: updated };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/requests/:id',
    { preHandler: authGuard },
    async (req, reply) => {
      const id = Number(req.params.id);
      const request = await repository.getRequest(id);
      if (!request) return reply.status(404).send({ error: 'Request not found' });
      const events = await repository.listEvents(id);
      return { request, events };
    },
  );

  app.post('/api/requests', { preHandler: authGuard }, async (req, reply) => {
    const user = resolveAuthUser(req, config)!;
    const parsed = createRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid request payload', issues: parsed.error.issues });
    }

    const input = parsed.data;
    const blueprint = await repository.getBlueprint(input.blueprintId);
    if (!blueprint) {
      return reply.status(404).send({ error: `Unknown blueprint: ${input.blueprintId}` });
    }

    try {
      await quotaService.checkAndReserve({
        teamId: user.teamId,
        vcpu: input.vcpu,
        ramGb: input.ramGb,
        diskGb: input.diskGb,
      });
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        return reply.status(409).send({ error: 'QuotaExceeded', message: err.message });
      }
      throw err;
    }

    const policy = await repository.getApprovalPolicyByEnvironment(input.environment);
    const evaluation = evaluateApprovalPolicy(policy, input.environment, input.vcpu, input.ramGb);
    const needsApproval = evaluation.requiresApproval;
    const initialStatus = needsApproval ? 'PENDING_APPROVAL' : 'PROVISIONING';

    const tempHcl = generateTerraformHcl(
      {
        requestId: 0,
        vmName: input.vmName,
        target: blueprint.target,
        environment: input.environment,
        vcpu: input.vcpu,
        ramGb: input.ramGb,
        diskGb: input.diskGb,
        os: input.os,
        ownerEmail: user.email,
      },
      config,
    );

    const leaseHours =
      input.leaseHours !== undefined
        ? input.leaseHours
        : input.environment === 'prod'
          ? null
          : 168;
    const expiresAt =
      leaseHours !== null ? new Date(Date.now() + leaseHours * 3600 * 1000) : null;

    const created = await repository.createRequest({
      blueprintId: blueprint.id,
      teamId: user.teamId,
      requesterId: user.id,
      requesterEmail: user.email,
      vmName: input.vmName,
      environment: input.environment,
      target: blueprint.target,
      vcpu: input.vcpu,
      ramGb: input.ramGb,
      diskGb: input.diskGb,
      os: input.os,
      status: initialStatus,
      generatedHcl: tempHcl.replace(/Request #0/g, 'Request #generated'),
      leaseHours,
      expiresAt,
    });

    await repository.addEvent(
      created.id,
      'submitted',
      'succeeded',
      `Submitted by ${user.name} (${user.role} via ${user.authSource}); team quota reserved.`,
    );

    if (needsApproval) {
      await repository.addEvent(
        created.id,
        'approval_gate',
        'waiting',
        evaluation.reason,
      );
    } else {
      await repository.addEvent(
        created.id,
        'approval_gate',
        'succeeded',
        evaluation.reason,
      );
      await provisionQueue.add(`provision-${created.id}`, {
        requestId: created.id,
        action: 'provision',
      });
    }

    return reply.status(201).send({ request: created });
  });

  app.post<{ Params: { id: string } }>(
    '/api/requests/:id/approve',
    { preHandler: requireRole(['approver', 'admin'], config, denylist) },
    async (req, reply) => {
      const user = resolveAuthUser(req, config)!;
      const id = Number(req.params.id);
      const existing = await repository.getRequest(id);
      if (!existing) return reply.status(404).send({ error: 'Request not found' });
      if (existing.status !== 'PENDING_APPROVAL') {
        return reply.status(409).send({ error: `Cannot approve request in status ${existing.status}` });
      }

      await repository.updateStatus(id, { status: 'PROVISIONING', approver_id: user.id });
      await repository.addEvent(id, 'approval_gate', 'succeeded', `Approved by ${user.name}.`);
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'REQUEST_APPROVED',
        resourceType: 'infra_request',
        resourceId: String(id),
      });
      await provisionQueue.add(`provision-${id}`, { requestId: id, action: 'provision' });

      return { ok: true, id, status: 'PROVISIONING' };
    },
  );

  app.post<{ Params: { id: string }; Body: { reason?: string } }>(
    '/api/requests/:id/reject',
    { preHandler: requireRole(['approver', 'admin'], config, denylist) },
    async (req, reply) => {
      const user = resolveAuthUser(req, config)!;
      const id = Number(req.params.id);
      const existing = await repository.getRequest(id);
      if (!existing) return reply.status(404).send({ error: 'Request not found' });
      if (existing.status !== 'PENDING_APPROVAL') {
        return reply.status(409).send({ error: `Cannot reject request in status ${existing.status}` });
      }

      const reason = req.body?.reason ?? 'Rejected by approver';
      await repository.updateStatus(id, {
        status: 'REJECTED',
        approver_id: user.id,
        rejection_reason: reason,
      });
      await quotaService.release({
        teamId: existing.team_id,
        vcpu: existing.vcpu,
        ramGb: existing.ram_gb,
        diskGb: existing.disk_gb,
      });
      await repository.addEvent(
        id,
        'approval_gate',
        'rejected',
        `Rejected by ${user.name}: ${reason}. Quota released.`,
      );

      return { ok: true, id, status: 'REJECTED' };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/requests/:id/destroy',
    { preHandler: authGuard },
    async (req, reply) => {
      const user = resolveAuthUser(req, config)!;
      const id = Number(req.params.id);
      const existing = await repository.getRequest(id);
      if (!existing) return reply.status(404).send({ error: 'Request not found' });
      if (existing.requester_id !== user.id && user.role !== 'admin') {
        return reply
          .status(403)
          .send({ error: 'Only the requester or an admin can destroy this resource' });
      }
      if (existing.status !== 'COMPLETED') {
        return reply.status(409).send({ error: `Cannot destroy request in status ${existing.status}` });
      }

      await repository.updateStatus(id, { status: 'DESTROYING' });
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'RESOURCE_DESTROY_TRIGGERED',
        resourceType: 'infra_request',
        resourceId: String(id),
      });
      await provisionQueue.add(`destroy-${id}`, { requestId: id, action: 'destroy' });
      return { ok: true, id, status: 'DESTROYING' };
    },
  );

  app.post<{ Params: { id: string }; Body?: { hours?: number } }>(
    '/api/requests/:id/renew',
    { preHandler: authGuard },
    async (req, reply) => {
      const user = resolveAuthUser(req, config)!;
      const id = Number(req.params.id);
      const existing = await repository.getRequest(id);
      if (!existing) return reply.status(404).send({ error: 'Request not found' });
      if (existing.requester_id !== user.id && user.role !== 'admin') {
        return reply
          .status(403)
          .send({ error: 'Only the requester or an admin can renew this lease' });
      }
      if (existing.status !== 'COMPLETED') {
        return reply.status(409).send({ error: `Cannot renew lease in status ${existing.status}` });
      }
      const additionalHours = Math.min(8760, Math.max(1, Number(req.body?.hours ?? 72)));
      const updated = await repository.renewLease(id, additionalHours);
      await repository.addEvent(
        id,
        'lease_renewed',
        'succeeded',
        `Lease extended by +${additionalHours}h by ${user.name}.`,
      );
      await repository.recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'LEASE_RENEWED',
        resourceType: 'infra_request',
        resourceId: String(id),
        metadata: { additionalHours },
      });
      return { request: updated };
    },
  );
}
