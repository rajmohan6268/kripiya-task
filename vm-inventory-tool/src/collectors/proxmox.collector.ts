import { AppConfig } from '../config/env';
import { CollectOptions, CollectedVmRecord, PlatformCollector } from '../domain/collector.interface';
import { normalizeVm, PowerState } from '../domain/normalized-vm';
import { getMockFixtures } from './fixtures/scenarios';

interface ProxmoxVmShape {
  vmid?: number | string;
  name?: string;
  node?: string;
  status?: string;
  maxcpu?: number;
  maxmem?: number;
  maxdisk?: number;
  ostype?: string;
  osName?: string;
  ips?: string[];
  tags?: string;
}

function mapProxmoxPowerState(status?: string): PowerState {
  switch (status) {
    case 'running':
      return 'running';
    case 'stopped':
      return 'stopped';
    case 'paused':
      return 'suspended';
    default:
      return 'unknown';
  }
}

function parseProxmoxTags(rawTags?: string): Record<string, string> {
  if (!rawTags) return {};
  const result: Record<string, string> = {};
  for (const part of rawTags.split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
    const [k, v] = part.split('=');
    if (v !== undefined) {
      result[k.trim()] = v.trim();
    } else {
      result[part] = 'true';
    }
  }
  return result;
}

export class ProxmoxCollector implements PlatformCollector {
  readonly provider = 'proxmox' as const;
  readonly mode: 'mock' | 'live';

  constructor(private readonly config: AppConfig) {
    this.mode = config.COLLECTOR_MODE_PROXMOX;
  }

  async collect(options?: CollectOptions): Promise<CollectedVmRecord[]> {
    const rawItems =
      this.mode === 'live'
        ? await this.fetchLiveVms()
        : getMockFixtures('proxmox', options?.scenario ?? this.config.FIXTURE_SCENARIO);

    return rawItems.map((raw) => ({
      raw,
      normalized: this.normalize(raw as ProxmoxVmShape),
    }));
  }

  private async fetchLiveVms(): Promise<Record<string, unknown>[]> {
    const { PROXMOX_URL, PROXMOX_TOKEN_ID, PROXMOX_TOKEN_SECRET } = this.config;
    if (!PROXMOX_URL || !PROXMOX_TOKEN_ID || !PROXMOX_TOKEN_SECRET) {
      throw new Error('Proxmox live mode requires PROXMOX_URL, PROXMOX_TOKEN_ID, and PROXMOX_TOKEN_SECRET');
    }

    const res = await fetch(`${PROXMOX_URL.replace(/\/$/, '')}/api2/json/cluster/resources?type=vm`, {
      headers: {
        Authorization: `PVEAPIToken=${PROXMOX_TOKEN_ID}=${PROXMOX_TOKEN_SECRET}`,
      },
    });
    if (!res.ok) {
      throw new Error(`Proxmox API failed: ${res.status}`);
    }
    const payload = (await res.json()) as { data?: Record<string, unknown>[] };
    return payload.data ?? [];
  }

  normalize(raw: ProxmoxVmShape) {
    const tags = parseProxmoxTags(raw.tags);
    const ramMb = raw.maxmem ? Math.round(raw.maxmem / (1024 * 1024)) : 4096;
    const diskGb = raw.maxdisk ? Math.round(raw.maxdisk / (1024 * 1024 * 1024)) : 50;

    return normalizeVm({
      externalId: `pve-${raw.vmid ?? 'unknown'}`,
      provider: 'proxmox',
      hostname: raw.name ?? `pve-vm-${raw.vmid}`,
      ips: raw.ips ?? [],
      os: raw.osName ?? raw.ostype ?? 'Linux',
      cpuCores: raw.maxcpu ?? 2,
      ramMb,
      diskGb,
      tags,
      owner: tags.owner ?? null,
      powerState: mapProxmoxPowerState(raw.status),
      clusterRegion: raw.node ? `proxmox-${raw.node}` : 'proxmox-lab',
    });
  }
}
