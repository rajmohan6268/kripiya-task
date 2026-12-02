import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const modeSchema = z.enum(['mock', 'live']).default('mock');

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3200),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),

  AUTH_MODE: z.enum(['mock', 'ldap', 'saml']).default('mock'),
  SESSION_SECRET: z.string().min(16).default('dev-portal-session-secret-change-in-prod'),
  SAML_AUDIENCE: z.string().optional(),
  SAML_REQUIRE_SIGNATURE: z.coerce.boolean().default(false),
  LDAP_URL: z.string().optional(),
  LDAP_BIND_DN: z.string().optional(),
  LDAP_BIND_PASSWORD: z.string().optional(),
  LDAP_BASE_DN: z.string().optional(),

  GITLAB_MODE: modeSchema,
  GITLAB_URL: z.string().default('https://gitlab.example.com'),
  GITLAB_PROJECT_ID: z.string().optional(),
  GITLAB_TRIGGER_TOKEN: z.string().optional(),
  GITLAB_PRIVATE_TOKEN: z.string().optional(),
  GITLAB_REF: z.string().default('main'),

  AWX_MODE: modeSchema,
  AWX_URL: z.string().default('https://awx.example.com'),
  AWX_TOKEN: z.string().optional(),
  AWX_JOB_TEMPLATE_ID: z.string().optional(),

  PROXMOX_ENDPOINT: z.string().default('https://proxmox.example.local:8006/api2/json'),
  PROXMOX_NODE: z.string().default('pve-node-1'),
  PROXMOX_STORAGE: z.string().default('local-lvm'),

  AWS_REGION: z.string().default('us-east-1'),
  AWS_SUBNET_ID: z.string().default('subnet-0123456789abcdef0'),
});

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | null = null;
export function getConfig(): AppConfig {
  if (!cached) {
    cached = envSchema.parse(process.env);
  }
  return cached;
}

export function assertSafeProductionConfig(config: AppConfig): void {
  if (
    config.AUTH_MODE !== 'mock' &&
    config.SESSION_SECRET === 'dev-portal-session-secret-change-in-prod'
  ) {
    throw new Error(
      'Refusing to start in non-mock AUTH_MODE with default SESSION_SECRET. Set a strong SESSION_SECRET in .env.',
    );
  }
}
