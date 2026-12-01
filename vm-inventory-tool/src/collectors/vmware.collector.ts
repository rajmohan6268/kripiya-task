import { AppConfig } from '../config/env';
import { CollectOptions, CollectedVmRecord, PlatformCollector } from '../domain/collector.interface';
import { normalizeVm, PowerState } from '../domain/normalized-vm';
import { getMockFixtures } from './fixtures/scenarios';

interface VmwareVmShape {
  vm?: string;
  name?: string;
  power_state?: string;
  cpu?: { count?: number };
  memory?: { size_MiB?: number };
  disks?: Array<{ capacity?: number }>;
  guest_OS?: string;
  cluster?: string;
  ips?: string[];
  tags?: Record<string, string>;
}

function mapVmwarePowerState(state?: string): PowerState {
  switch (state) {
    case 'POWERED_ON':
      return 'running';
    case 'POWERED_OFF':
      return 'stopped';
    case 'SUSPENDED':
      return 'suspended';
    default:
      return 'unknown';
  }
}

export class VmwareCollector implements PlatformCollector {
  readonly provider = 'vmware' as const;
  readonly mode: 'mock' | 'live';

  constructor(private readonly config: AppConfig) {
    this.mode = config.COLLECTOR_MODE_VMWARE;
  }

  async collect(options?: CollectOptions): Promise<CollectedVmRecord[]> {
    const rawItems =
      this.mode === 'live'
        ? await this.fetchLiveVms()
        : getMockFixtures('vmware', options?.scenario ?? this.config.FIXTURE_SCENARIO);

    return rawItems.map((raw) => ({
      raw,
      normalized: this.normalize(raw as VmwareVmShape),
    }));
  }

  private async fetchLiveVms(): Promise<Record<string, unknown>[]> {
    const { VMWARE_URL, VMWARE_USERNAME, VMWARE_PASSWORD } = this.config;
    if (!VMWARE_URL || !VMWARE_USERNAME || !VMWARE_PASSWORD) {
      throw new Error('VMware live mode requires VMWARE_URL, VMWARE_USERNAME, and VMWARE_PASSWORD');
    }

    const baseUrl = VMWARE_URL.replace(/\/$/, '');
    const authHeader = `Basic ${Buffer.from(`${VMWARE_USERNAME}:${VMWARE_PASSWORD}`).toString('base64')}`;
    const sessionRes = await fetch(`${baseUrl}/api/session`, {
      method: 'POST',
      headers: { Authorization: authHeader },
    });
    if (!sessionRes.ok) {
      throw new Error(`VMware vSphere session auth failed: ${sessionRes.status}`);
    }
    const sessionId = (await sessionRes.json()) as string;

    const vmRes = await fetch(`${baseUrl}/api/vcenter/vm`, {
      headers: { 'vmware-api-session-id': sessionId },
    });
    if (!vmRes.ok) {
      throw new Error(`VMware vSphere VM list failed: ${vmRes.status}`);
    }
    return (await vmRes.json()) as Record<string, unknown>[];
  }

  normalize(raw: VmwareVmShape) {
    const diskBytes = (raw.disks ?? []).reduce((sum, d) => sum + Number(d.capacity ?? 0), 0);
    const diskGb = diskBytes ? Math.round(diskBytes / (1024 * 1024 * 1024)) : 80;
    const tags = raw.tags ?? {};

    return normalizeVm({
      externalId: raw.vm ?? 'unknown-vmware-id',
      provider: 'vmware',
      hostname: raw.name ?? 'vmware-vm',
      ips: raw.ips ?? [],
      os: raw.guest_OS ?? 'Linux',
      cpuCores: raw.cpu?.count ?? 2,
      ramMb: raw.memory?.size_MiB ?? 4096,
      diskGb,
      tags,
      owner: tags.owner ?? null,
      powerState: mapVmwarePowerState(raw.power_state),
      clusterRegion: raw.cluster ?? 'vsphere-dc1-cluster-a',
    });
  }
}
