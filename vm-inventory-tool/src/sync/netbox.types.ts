import { NormalizedVM, PowerState, ProviderName } from '../domain/normalized-vm';

export type NetBoxVmStatus = 'active' | 'offline' | 'staged' | 'decommissioning';

export interface NetBoxVirtualMachine {
  id: number;
  name: string;
  status: { value: NetBoxVmStatus; label?: string } | NetBoxVmStatus;
  vcpus: number | null;
  memory: number | null;
  disk: number | null;
  cluster?: { id: number; name: string } | null;
  primary_ip4?: { id: number; address: string } | null;
  tags: Array<{ id?: number; name: string; slug: string }>;
  custom_fields: {
    external_id?: string | null;
    provider?: ProviderName | null;
    owner?: string | null;
    source_checksum?: string | null;
    last_synced_at?: string | null;
  };
}

export interface NetBoxGateway {
  ensureCluster(clusterName: string, provider: ProviderName): Promise<number>;
  listManagedVms(provider?: ProviderName): Promise<NetBoxVirtualMachine[]>;
  createVm(vm: NormalizedVM, clusterId: number): Promise<NetBoxVirtualMachine>;
  updateVm(netboxId: number, vm: NormalizedVM, clusterId: number): Promise<NetBoxVirtualMachine>;
  decommissionVm(netboxId: number): Promise<void>;
}

export function mapPowerStateToNetBoxStatus(powerState: PowerState): NetBoxVmStatus {
  switch (powerState) {
    case 'running':
      return 'active';
    case 'stopped':
    case 'suspended':
      return 'offline';
    default:
      return 'staged';
  }
}

export function extractNetBoxStatusValue(vm: NetBoxVirtualMachine): NetBoxVmStatus {
  return typeof vm.status === 'string' ? vm.status : vm.status.value;
}
