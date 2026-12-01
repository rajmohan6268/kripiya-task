import { AppConfig } from '../config/env';
import { CollectOptions, CollectedVmRecord, PlatformCollector } from '../domain/collector.interface';
import { normalizeVm, PowerState } from '../domain/normalized-vm';
import { getMockFixtures } from './fixtures/scenarios';

interface AzureVmShape {
  id?: string;
  name?: string;
  location?: string;
  properties?: {
    hardwareProfile?: { vmSize?: string; vcpus?: number; ramMb?: number };
    storageProfile?: { osDisk?: { osType?: string; osVersion?: string; diskSizeGB?: number } };
    instanceView?: { statuses?: Array<{ code?: string }> };
  };
  ips?: string[];
  tags?: Record<string, string>;
}

function mapAzurePowerState(statuses?: Array<{ code?: string }>): PowerState {
  const code = statuses?.find((s) => s.code?.startsWith('PowerState/'))?.code ?? '';
  if (code.includes('running')) return 'running';
  if (code.includes('stopped') || code.includes('deallocated')) return 'stopped';
  return 'unknown';
}

export class AzureCollector implements PlatformCollector {
  readonly provider = 'azure' as const;
  readonly mode: 'mock' | 'live';

  constructor(private readonly config: AppConfig) {
    this.mode = config.COLLECTOR_MODE_AZURE;
  }

  async collect(options?: CollectOptions): Promise<CollectedVmRecord[]> {
    const rawItems =
      this.mode === 'live'
        ? await this.fetchLiveVms()
        : getMockFixtures('azure', options?.scenario ?? this.config.FIXTURE_SCENARIO);

    return rawItems.map((raw) => ({
      raw,
      normalized: this.normalize(raw as AzureVmShape),
    }));
  }

  private async fetchLiveVms(): Promise<Record<string, unknown>[]> {
    const { AZURE_SUBSCRIPTION_ID, AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET } =
      this.config;
    if (!AZURE_SUBSCRIPTION_ID || !AZURE_TENANT_ID || !AZURE_CLIENT_ID || !AZURE_CLIENT_SECRET) {
      throw new Error('Azure live mode requires AZURE_SUBSCRIPTION_ID, AZURE_TENANT_ID, AZURE_CLIENT_ID, and AZURE_CLIENT_SECRET');
    }

    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${AZURE_TENANT_ID}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: AZURE_CLIENT_ID,
          client_secret: AZURE_CLIENT_SECRET,
          scope: 'https://management.azure.com/.default',
        }),
      },
    );
    if (!tokenRes.ok) {
      throw new Error(`Azure OAuth failed: ${tokenRes.status}`);
    }
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    const vmRes = await fetch(
      `https://management.azure.com/subscriptions/${AZURE_SUBSCRIPTION_ID}/providers/Microsoft.Compute/virtualMachines?api-version=2024-07-01`,
      { headers: { Authorization: `Bearer ${access_token}` } },
    );
    if (!vmRes.ok) {
      throw new Error(`Azure Compute API failed: ${vmRes.status}`);
    }
    const data = (await vmRes.json()) as { value?: Record<string, unknown>[] };
    return data.value ?? [];
  }

  normalize(raw: AzureVmShape) {
    const osDisk = raw.properties?.storageProfile?.osDisk;
    const os = [osDisk?.osType, osDisk?.osVersion].filter(Boolean).join(' ') || 'Linux';
    const tags = raw.tags ?? {};

    return normalizeVm({
      externalId: raw.id ?? raw.name ?? 'unknown-azure-id',
      provider: 'azure',
      hostname: raw.name ?? 'azure-vm',
      ips: raw.ips ?? [],
      os,
      cpuCores: raw.properties?.hardwareProfile?.vcpus ?? 2,
      ramMb: raw.properties?.hardwareProfile?.ramMb ?? 8192,
      diskGb: osDisk?.diskSizeGB ?? 64,
      tags,
      owner: tags.owner ?? null,
      powerState: mapAzurePowerState(raw.properties?.instanceView?.statuses),
      clusterRegion: `azure-${raw.location ?? 'eastus'}`,
    });
  }
}
