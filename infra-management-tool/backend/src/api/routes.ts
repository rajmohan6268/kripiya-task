import { Queue } from 'bullmq';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requiresManualApproval } from '../approvals/policy';
import { requireRole, resolveAuthUser } from '../auth/rbac';
import { AppConfig } from '../config/env';
import { ProvisionJobData } from '../jobs/orchestrator';
import { RequestRepository } from '../persistence/request.repository';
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
});

export function registerRoutes(deps: {
  app: FastifyInstance;
  config: AppConfig;
  repository: RequestRepository;
  quotaService: QuotaService;
  provisionQueue: Queue<ProvisionJobData>;
}): void {
  const { app, config, repository, quotaService, provisionQueue } = deps;

  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  app.get('/api/me', async (req) => resolveAuthUser(req));

  app.get('/api/catalog', async () => {
    const blueprints = await repository.listBlueprints();
    return { blueprints };
  });

  app.get('/api/quotas', async () => {
    const quotas = await quotaService.listQuotas();
    return { quotas };
  });

  app.get('/api/requests', async () => {
    const requests = await repository.listRequests();
    return { requests };
  });

  app.get<{ Params: { id: string } }>('/api/requests/:id', async (req, reply) => {
    const id = Number(req.params.id);
    const request = await repository.getRequest(id);
    if (!request) return reply.status(404).send({ error: 'Request not found' });
    const events = await repository.listEvents(id);
    return { request, events };
  });

  app.post('/api/requests', async (req, reply) => {
    const user = resolveAuthUser(req);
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

    const needsApproval = requiresManualApproval(
      input.environment,
      input.vcpu,
      input.ramGb,
      blueprint.requires_approval_in_prod,
    );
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
    });

    await repository.addEvent(
      created.id,
      'submitted',
      'succeeded',
      `Submitted by ${user.name} (${user.role}); team quota reserved.`,
    );

    if (needsApproval) {
      await repository.addEvent(
        created.id,
        'approval_gate',
        'waiting',
        'Awaiting approver sign-off (prod environment or high resource spec).',
      );
    } else {
      await provisionQueue.add(`provision-${created.id}`, {
        requestId: created.id,
        action: 'provision',
      });
    }

    return reply.status(201).send({ request: created });
  });

  app.post<{ Params: { id: string } }>(
    '/api/requests/:id/approve',
    { preHandler: requireRole(['approver', 'admin']) },
    async (req, reply) => {
      const user = resolveAuthUser(req);
      const id = Number(req.params.id);
      const existing = await repository.getRequest(id);
      if (!existing) return reply.status(404).send({ error: 'Request not found' });
      if (existing.status !== 'PENDING_APPROVAL') {
        return reply.status(409).send({ error: `Cannot approve request in status ${existing.status}` });
      }

      await repository.updateStatus(id, { status: 'PROVISIONING', approver_id: user.id });
      await repository.addEvent(id, 'approval_gate', 'succeeded', `Approved by ${user.name}.`);
      await provisionQueue.add(`provision-${id}`, { requestId: id, action: 'provision' });

      return { ok: true, id, status: 'PROVISIONING' };
    },
  );

  app.post<{ Params: { id: string }; Body: { reason?: string } }>(
    '/api/requests/:id/reject',
    { preHandler: requireRole(['approver', 'admin']) },
    async (req, reply) => {
      const user = resolveAuthUser(req);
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

  app.post<{ Params: { id: string } }>('/api/requests/:id/destroy', async (req, reply) => {
    const user = resolveAuthUser(req);
    const id = Number(req.params.id);
    const existing = await repository.getRequest(id);
    if (!existing) return reply.status(404).send({ error: 'Request not found' });
    if (existing.requester_id !== user.id && user.role !== 'admin') {
      return reply.status(403).send({ error: 'Only the requester or an admin can destroy this resource' });
    }
    if (existing.status !== 'COMPLETED') {
      return reply.status(409).send({ error: `Cannot destroy request in status ${existing.status}` });
    }

    await provisionQueue.add(`destroy-${id}`, { requestId: id, action: 'destroy' });
    return { ok: true, id, status: 'DESTROYING' };
  });
}
