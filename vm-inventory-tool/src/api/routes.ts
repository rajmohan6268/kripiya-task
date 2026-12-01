import { Queue } from 'bullmq';
import { FastifyInstance } from 'fastify';
import { FixtureScenario } from '../collectors/fixtures/scenarios';
import { PROVIDERS, ProviderName } from '../domain/normalized-vm';
import { SyncJobData } from '../jobs/queue';
import { InventoryRepository } from '../persistence/inventory.repository';
import { SyncEngine } from '../sync/sync.engine';

interface RegisterRoutesDeps {
  app: FastifyInstance;
  syncEngine: SyncEngine;
  syncQueue: Queue<SyncJobData>;
  repository: InventoryRepository;
}

function isValidProvider(value: string): value is ProviderName {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function registerRoutes({
  app,
  syncEngine,
  syncQueue,
  repository,
}: RegisterRoutesDeps): void {
  app.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

  app.post<{
    Querystring: { async?: string; scenario?: FixtureScenario };
  }>('/api/sync', async (req) => {
    const scenario = req.query.scenario;
    if (req.query.async === 'true') {
      const jobs = await Promise.all(
        PROVIDERS.map((provider) => syncQueue.add(`manual-sync-${provider}`, { provider, scenario })),
      );
      return { queued: true, jobIds: jobs.map((j) => j.id) };
    }

    const results = await syncEngine.syncAll({ scenario });
    return { queued: false, results };
  });

  app.post<{
    Params: { provider: string };
    Querystring: { async?: string; scenario?: FixtureScenario };
  }>('/api/sync/:provider', async (req, reply) => {
    const { provider } = req.params;
    if (!isValidProvider(provider)) {
      return reply.status(400).send({ error: `Unsupported provider: ${provider}` });
    }

    const scenario = req.query.scenario;
    if (req.query.async === 'true') {
      const job = await syncQueue.add(`manual-sync-${provider}`, { provider, scenario });
      return { queued: true, jobId: job.id, provider };
    }

    const result = await syncEngine.syncProvider(provider, { scenario });
    return { queued: false, result };
  });

  app.get('/api/vms', async () => {
    const vms = await repository.getActiveSnapshots();
    return { count: vms.length, vms };
  });

  app.get('/api/runs', async () => {
    const runs = await repository.getRecentSyncRuns(25);
    return { count: runs.length, runs };
  });

  app.get('/api/reports/drift', async () => {
    const reports = await repository.getReportsByType(['drift']);
    return { count: reports.length, reports };
  });

  app.get('/api/reports/orphans', async () => {
    const reports = await repository.getReportsByType(['orphan', 'missing_owner']);
    return { count: reports.length, reports };
  });
}
