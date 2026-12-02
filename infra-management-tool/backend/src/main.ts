import cors from '@fastify/cors';
import Fastify from 'fastify';
import { registerRoutes } from './api/routes';
import { assertSafeProductionConfig, getConfig } from './config/env';
import { AwxClient } from './integrations/awx.client';
import { GitLabClient } from './integrations/gitlab.client';
import {
  createProvisionQueue,
  createProvisionWorker,
  createRedisConnection,
  scheduleLeaseReaper,
} from './jobs/orchestrator';
import { createDbPool, runMigrationsAndSeed } from './persistence/db';
import { RequestRepository } from './persistence/request.repository';
import { UserRepository } from './persistence/user.repository';
import { QuotaService } from './quotas/quota.service';

async function bootstrap(): Promise<void> {
  const config = getConfig();
  assertSafeProductionConfig(config);
  const app = Fastify({ logger: { level: config.LOG_LEVEL } });
  await app.register(cors, { origin: true });

  const pool = createDbPool(config.DATABASE_URL);
  await runMigrationsAndSeed(pool);

  const repository = new RequestRepository(pool);
  const userRepository = new UserRepository(pool);
  const quotaService = new QuotaService(pool);
  const gitlab = new GitLabClient(config);
  const awx = new AwxClient(config);

  const redis = createRedisConnection(config.REDIS_URL);
  const provisionQueue = createProvisionQueue(redis);
  const worker = createProvisionWorker({
    connection: redis,
    repository,
    quotaService,
    gitlab,
    awx,
    queue: provisionQueue,
  });

  await scheduleLeaseReaper(provisionQueue);

  worker.on('failed', (job, err) => {
    app.log.error({ jobId: job?.id, err: err.message }, 'Provisioning job failed');
  });

  const denylist = {
    isRevoked: async (jti: string) => (await redis.exists(`revoked:jti:${jti}`)) === 1,
    revoke: async (jti: string, ttlSeconds: number) => {
      await redis.set(`revoked:jti:${jti}`, '1', 'EX', ttlSeconds);
    },
  };

  registerRoutes({ app, config, repository, userRepository, quotaService, provisionQueue, denylist });

  const shutdown = async () => {
    await worker.close();
    await provisionQueue.close();
    await redis.quit();
    await pool.end();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  app.log.info(`Infrastructure Management API listening on port ${config.PORT}`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
