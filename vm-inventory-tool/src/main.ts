import Fastify from 'fastify';
import { registerRoutes } from './api/routes';
import { createCollectorRegistry } from './collectors/collector.registry';
import { getConfig } from './config/env';
import {
  createRedisConnection,
  createSyncQueue,
  createSyncWorker,
  scheduleRecurringSyncJobs,
} from './jobs/queue';
import { createDbPool, runMigrations } from './persistence/db';
import { InventoryRepository } from './persistence/inventory.repository';
import { NetBoxClient } from './sync/netbox.client';
import { SyncEngine } from './sync/sync.engine';

async function bootstrap(): Promise<void> {
  const config = getConfig();
  const app = Fastify({ logger: { level: config.LOG_LEVEL } });

  const pool = createDbPool(config.DATABASE_URL);
  await runMigrations(pool);
  const repository = new InventoryRepository(pool);

  const collectors = createCollectorRegistry(config);
  const netbox = new NetBoxClient(config.NETBOX_URL, config.NETBOX_TOKEN);
  const syncEngine = new SyncEngine(collectors, netbox, repository);

  const redis = createRedisConnection(config.REDIS_URL);
  const syncQueue = createSyncQueue(redis);

  const worker = createSyncWorker(redis, async (jobData) => {
    app.log.info({ provider: jobData.provider, scenario: jobData.scenario }, 'Running sync job');
    return syncEngine.syncProvider(jobData.provider, { scenario: jobData.scenario });
  });

  worker.on('failed', (job, err) => {
    app.log.error({ jobId: job?.id, err: err.message }, 'Sync job failed');
  });

  await scheduleRecurringSyncJobs(syncQueue, config);

  registerRoutes({ app, syncEngine, syncQueue, repository });

  const shutdown = async () => {
    await worker.close();
    await syncQueue.close();
    await redis.quit();
    await pool.end();
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  app.log.info(`VM Inventory Service listening on port ${config.PORT}`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
