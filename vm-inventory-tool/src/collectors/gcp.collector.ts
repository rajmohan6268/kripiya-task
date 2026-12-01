import { AppConfig } from '../config/env';
import { CollectOptions, CollectedVmRecord, PlatformCollector } from '../domain/collector.interface';
import { normalizeVm, PowerState } from '../domain/normalized-vm';
import { getMockFixtures } from './fixtures/scenarios';

interface GcpVmShape {
  id?: string;
  name?: string;
  zone?: string;
  machineType?: string;
  status?: string;
  cpuCount?: number;
  ramMb?: number;
  disks?: Array<{ diskSizeGb?: number }>;
  guestOs?: string;
  networkInterfaces?: Array<{ networkIP?: string }>;
  labels?: Record<string, string>;
}

function mapGcpPowerState(status?: string): PowerState {
  switch (status?.toUpperCase()) {
    case 'RUNNING':
      return 'running';
    case 'TERMINATED':
    case 'STOPPED':
    case 'STOPPING':
      return 'stopped';
    case 'SUSPENDED':
      return 'suspended';
    default:
      return 'unknown';
  }
}

export class GcpCollector implements PlatformCollector {
  readonly provider = 'gcp' as const;
  readonly mode: 'mock' | 'live';

  constructor(private readonly config: AppConfig) {
    this.mode = config.COLLECTOR_MODE_GCP;
  }

  async collect(options?: CollectOptions): Promise<CollectedVmRecord[]> {
    const rawItems =
      this.mode === 'live'
        ? await this.fetchLiveVms()
        : getMockFixtures('gcp', options?.scenario ?? this.config.FIXTURE_SCENARIO);

    return rawItems.map((raw) => ({
      raw,
      normalized: this.normalize(raw as GcpVmShape),
    }));
  }

  private async fetchLiveVms(): Promise<Record<string, unknown>[]> {
    const { GCP_PROJECT_ID, GCP_ZONE, GCP_ACCESS_TOKEN } = this.config;
    if (!GCP_PROJECT_ID || !GCP_ACCESS_TOKEN) {
      throw new Error('GCP live mode requires GCP_PROJECT_ID and GCP_ACCESS_TOKEN');
    }

    const res = await fetch(
      `https://compute.googleapis.com/compute/v1/projects/${GCP_PROJECT_ID}/zones/${GCP_ZONE}/instances`,
      { headers: { Authorization: `Bearer ${GCP_ACCESS_TOKEN}` } },
    );
    if (!res.ok) {
      throw new Error(`GCP Compute API failed: ${res.status}`);
    }
    const data = (await res.json()) as { items?: Record<string, unknown>[] };
    return data.items ?? [];
  }

  normalize(raw: GcpVmShape) {
    const zoneShort = raw.zone?.split('/').pop() ?? this.config.GCP_ZONE;
    const region = zoneShort.replace(/-[a-z]$/, '');
    const ips = (raw.networkInterfaces ?? [])
      .map((nic) => nic.networkIP)
      .filter((ip): ip is string => Boolean(ip));
    const diskGb = (raw.disks ?? []).reduce((sum, d) => sum + Number(d.diskSizeGb ?? 0), 0) || 50;
    const tags = raw.labels ?? {};

    return normalizeVm({
      externalId: String(raw.id ?? raw.name ?? 'unknown-gcp-id'),
      provider: 'gcp',
      hostname: raw.name ?? 'gcp-vm',
      ips,
      os: raw.guestOs ?? 'Debian Linux',
      cpuCores: raw.cpuCount ?? 4,
      ramMb: raw.ramMb ?? 16384,
      diskGb,
      tags,
      owner: tags.owner ?? null,
      powerState: mapGcpPowerState(raw.status),
      clusterRegion: `gcp-${region}`,
    });
  }
}
