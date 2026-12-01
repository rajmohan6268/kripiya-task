import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { AppConfig } from '../config/env';
import { FixtureScenario } from '../collectors/fixtures/scenarios';
import { PROVIDERS, ProviderName } from '../domain/normalized-vm';

export interface SyncJobData {
  provider: ProviderName;
  scenario?: FixtureScenario;
}

export const SYNC_QUEUE_NAME = 'vm-inventory-sync';

export function createRedisConnection(redisUrl: string): IORedis {
  return new IORedis(redisUrl, { maxRetriesPerRequest: null });
}

export function createSyncQueue(connection: IORedis): Queue<SyncJobData> {
  return new Queue<SyncJobData>(SYNC_QUEUE_NAME, { connection });
}

export async function scheduleRecurringSyncJobs(
  queue: Queue<SyncJobData>,
  config: AppConfig,
): Promise<void> {
  for (const provider of PROVIDERS) {
    await queue.add(
      `scheduled-sync-${provider}`,
      { provider },
      {
        repeat: { every: config.SYNC_CRON_INTERVAL_MS },
        jobId: `repeat-${provider}`,
        removeOnComplete: 25,
        removeOnFail: 25,
      },
    );
  }
}

export function createSyncWorker(
  connection: IORedis,
  processor: (data: SyncJobData) => Promise<unknown>,
): Worker<SyncJobData> {
  return new Worker<SyncJobData>(
    SYNC_QUEUE_NAME,
    async (job) => processor(job.data),
    { connection, concurrency: 2 },
  );
}
