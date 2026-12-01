import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const collectorModeSchema = z.enum(['mock', 'live']).default('mock');

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  NETBOX_URL: z.string().url(),
  NETBOX_TOKEN: z.string().min(1),
  SYNC_CRON_INTERVAL_MS: z.coerce.number().int().positive().default(300_000),
  ORPHAN_THRESHOLD_MINUTES: z.coerce.number().int().positive().default(30),
  FIXTURE_SCENARIO: z.enum(['baseline', 'decommission']).default('baseline'),

  COLLECTOR_MODE_AWS: collectorModeSchema,
  COLLECTOR_MODE_AZURE: collectorModeSchema,
  COLLECTOR_MODE_GCP: collectorModeSchema,
  COLLECTOR_MODE_PROXMOX: collectorModeSchema,
  COLLECTOR_MODE_VMWARE: collectorModeSchema,

  AWS_REGION: z.string().default('us-east-1'),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),

  AZURE_SUBSCRIPTION_ID: z.string().optional(),
  AZURE_TENANT_ID: z.string().optional(),
  AZURE_CLIENT_ID: z.string().optional(),
  AZURE_CLIENT_SECRET: z.string().optional(),

  GCP_PROJECT_ID: z.string().optional(),
  GCP_ZONE: z.string().default('us-central1-a'),
  GCP_ACCESS_TOKEN: z.string().optional(),

  PROXMOX_URL: z.string().optional(),
  PROXMOX_TOKEN_ID: z.string().optional(),
  PROXMOX_TOKEN_SECRET: z.string().optional(),
  PROXMOX_INSECURE_TLS: z.coerce.boolean().default(false),

  VMWARE_URL: z.string().optional(),
  VMWARE_USERNAME: z.string().optional(),
  VMWARE_PASSWORD: z.string().optional(),
  VMWARE_INSECURE_TLS: z.coerce.boolean().default(false),
});

export type AppConfig = z.infer<typeof envSchema>;

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = envSchema.parse(process.env);
  }
  return cachedConfig;
}
