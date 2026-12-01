import { DescribeInstancesCommand, EC2Client, Instance } from '@aws-sdk/client-ec2';
import { AppConfig } from '../config/env';
import { CollectOptions, CollectedVmRecord, PlatformCollector } from '../domain/collector.interface';
import { normalizeVm, PowerState } from '../domain/normalized-vm';
import { getMockFixtures } from './fixtures/scenarios';

interface AwsMockShape {
  InstanceId?: string;
  InstanceType?: string;
  State?: { Name?: string };
  PrivateIpAddress?: string;
  PublicIpAddress?: string;
  Placement?: { AvailabilityZone?: string };
  PlatformDetails?: string;
  CpuOptions?: { CoreCount?: number; ThreadsPerCore?: number };
  MemoryMiB?: number;
  DiskGb?: number;
  Tags?: Array<{ Key?: string; Value?: string }>;
}

const INSTANCE_TYPE_SPECS: Record<string, { cpu: number; ramMb: number }> = {
  't3.micro': { cpu: 2, ramMb: 1024 },
  't3.small': { cpu: 2, ramMb: 2048 },
  't3.medium': { cpu: 2, ramMb: 4096 },
  't3.large': { cpu: 2, ramMb: 8192 },
  'm6i.large': { cpu: 2, ramMb: 8192 },
  'm6i.xlarge': { cpu: 4, ramMb: 16384 },
};

function mapAwsPowerState(state?: string): PowerState {
  switch (state) {
    case 'running':
      return 'running';
    case 'stopped':
    case 'stopping':
    case 'terminated':
      return 'stopped';
    default:
      return 'unknown';
  }
}

export class AwsCollector implements PlatformCollector {
  readonly provider = 'aws' as const;
  readonly mode: 'mock' | 'live';

  constructor(private readonly config: AppConfig) {
    this.mode = config.COLLECTOR_MODE_AWS;
  }

  async collect(options?: CollectOptions): Promise<CollectedVmRecord[]> {
    const rawItems =
      this.mode === 'live'
        ? await this.fetchLiveInstances()
        : getMockFixtures('aws', options?.scenario ?? this.config.FIXTURE_SCENARIO);

    return rawItems.map((raw) => ({
      raw,
      normalized: this.normalize(raw as AwsMockShape),
    }));
  }

  private async fetchLiveInstances(): Promise<Record<string, unknown>[]> {
    const client = new EC2Client({
      region: this.config.AWS_REGION,
      ...(this.config.AWS_ACCESS_KEY_ID && this.config.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: this.config.AWS_ACCESS_KEY_ID,
              secretAccessKey: this.config.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    });

    const response = await client.send(new DescribeInstancesCommand({}));
    const instances: Instance[] = [];
    for (const reservation of response.Reservations ?? []) {
      for (const instance of reservation.Instances ?? []) {
        instances.push(instance);
      }
    }
    return instances as unknown as Record<string, unknown>[];
  }

  normalize(raw: AwsMockShape) {
    const tags: Record<string, string> = {};
    for (const tag of raw.Tags ?? []) {
      if (tag.Key && tag.Value !== undefined) {
        tags[tag.Key] = tag.Value;
      }
    }

    const fallbackSpecs = INSTANCE_TYPE_SPECS[raw.InstanceType ?? ''] ?? { cpu: 2, ramMb: 4096 };
    const cpuCores =
      (raw.CpuOptions?.CoreCount ?? 0) * (raw.CpuOptions?.ThreadsPerCore ?? 1) || fallbackSpecs.cpu;
    const ramMb = raw.MemoryMiB ?? fallbackSpecs.ramMb;
    const ips = [raw.PrivateIpAddress, raw.PublicIpAddress].filter((ip): ip is string => Boolean(ip));
    const az = raw.Placement?.AvailabilityZone ?? `${this.config.AWS_REGION}a`;

    return normalizeVm({
      externalId: raw.InstanceId ?? 'unknown-aws-id',
      provider: 'aws',
      hostname: tags.Name ?? raw.InstanceId ?? 'aws-vm',
      ips,
      os: raw.PlatformDetails ?? 'Linux/UNIX',
      cpuCores,
      ramMb,
      diskGb: raw.DiskGb ?? 50,
      tags,
      owner: tags.owner ?? tags.Owner ?? null,
      powerState: mapAwsPowerState(raw.State?.Name),
      clusterRegion: `aws-${az.slice(0, -1)}`,
    });
  }
}
