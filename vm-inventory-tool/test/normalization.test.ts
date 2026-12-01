import { describe, expect, it } from 'vitest';
import { createCollectorRegistry } from '../src/collectors/collector.registry';
import { AppConfig } from '../src/config/env';
import { PROVIDERS } from '../src/domain/normalized-vm';

const testConfig: AppConfig = {
  PORT: 3000,
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://localhost:5432/test',
  REDIS_URL: 'redis://localhost:6379',
  NETBOX_URL: 'http://localhost:8000',
  NETBOX_TOKEN: 'test-token',
  SYNC_CRON_INTERVAL_MS: 300000,
  ORPHAN_THRESHOLD_MINUTES: 30,
  FIXTURE_SCENARIO: 'baseline',
  COLLECTOR_MODE_AWS: 'mock',
  COLLECTOR_MODE_AZURE: 'mock',
  COLLECTOR_MODE_GCP: 'mock',
  COLLECTOR_MODE_PROXMOX: 'mock',
  COLLECTOR_MODE_VMWARE: 'mock',
  AWS_REGION: 'us-east-1',
  GCP_ZONE: 'us-central1-a',
  PROXMOX_INSECURE_TLS: false,
  VMWARE_INSECURE_TLS: false,
};

describe('Platform Collectors & Normalization', () => {
  it('collects and normalizes mock VMs across all 5 providers', async () => {
    const registry = createCollectorRegistry(testConfig);

    for (const provider of PROVIDERS) {
      const records = await registry[provider].collect({ scenario: 'baseline' });
      expect(records.length).toBeGreaterThan(0);

      for (const { normalized } of records) {
        expect(normalized.provider).toBe(provider);
        expect(normalized.externalId).toBeTruthy();
        expect(normalized.hostname).toBe(normalized.hostname.toLowerCase());
        expect(normalized.cpuCores).toBeGreaterThan(0);
        expect(normalized.ramMb).toBeGreaterThan(0);
        expect(normalized.diskGb).toBeGreaterThan(0);
        expect(normalized.checksum).toHaveLength(64);
      }
    }
  });

  it('produces identical checksums across repeated runs and removes decommissioned VM in decommission scenario', async () => {
    const registry = createCollectorRegistry(testConfig);

    const first = await registry.aws.collect({ scenario: 'baseline' });
    const second = await registry.aws.collect({ scenario: 'baseline' });
    expect(first.map((r) => r.normalized.checksum)).toEqual(
      second.map((r) => r.normalized.checksum),
    );
    expect(first).toHaveLength(2);

    const decomm = await registry.aws.collect({ scenario: 'decommission' });
    expect(decomm).toHaveLength(1);
  });
});
