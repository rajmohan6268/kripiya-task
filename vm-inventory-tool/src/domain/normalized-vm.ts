import { createHash } from 'node:crypto';

export const PROVIDERS = ['aws', 'azure', 'gcp', 'proxmox', 'vmware'] as const;
export type ProviderName = (typeof PROVIDERS)[number];

export type PowerState = 'running' | 'stopped' | 'suspended' | 'unknown';

export interface NormalizedVMInput {
  externalId: string;
  provider: ProviderName;
  hostname: string;
  ips: string[];
  os: string;
  cpuCores: number;
  ramMb: number;
  diskGb: number;
  tags: Record<string, string>;
  owner: string | null;
  powerState: PowerState;
  clusterRegion: string;
}

export interface NormalizedVM extends NormalizedVMInput {
  checksum: string;
}

function sortRecord(record: Record<string, string>): Record<string, string> {
  return Object.keys(record)
    .sort()
    .reduce<Record<string, string>>((acc, key) => {
      acc[key.toLowerCase()] = String(record[key]);
      return acc;
    }, {});
}

/**
 * Produces a deterministic SHA-256 checksum over canonical VM attributes
 * so repeated syncs can skip unchanged records without writing to NetBox.
 */
export function computeVmChecksum(vm: NormalizedVMInput): string {
  const canonicalPayload = {
    externalId: vm.externalId,
    provider: vm.provider,
    hostname: vm.hostname.trim().toLowerCase(),
    ips: [...vm.ips].sort(),
    os: vm.os.trim(),
    cpuCores: vm.cpuCores,
    ramMb: vm.ramMb,
    diskGb: vm.diskGb,
    tags: sortRecord(vm.tags),
    owner: vm.owner ? vm.owner.trim() : null,
    powerState: vm.powerState,
    clusterRegion: vm.clusterRegion.trim(),
  };

  return createHash('sha256').update(JSON.stringify(canonicalPayload)).digest('hex');
}

export function normalizeVm(input: NormalizedVMInput): NormalizedVM {
  const normalizedTags = sortRecord(input.tags);
  const owner = input.owner ?? normalizedTags.owner ?? normalizedTags.team ?? null;

  const cleanInput: NormalizedVMInput = {
    ...input,
    hostname: input.hostname.trim().toLowerCase(),
    ips: [...new Set(input.ips.map((ip) => ip.trim()).filter(Boolean))].sort(),
    os: input.os.trim() || 'Unknown',
    tags: normalizedTags,
    owner: owner ? owner.trim() : null,
    clusterRegion: input.clusterRegion.trim(),
  };

  return {
    ...cleanInput,
    checksum: computeVmChecksum(cleanInput),
  };
}
