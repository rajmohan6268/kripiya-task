import { NormalizedVM, ProviderName } from '../domain/normalized-vm';
import { mapPowerStateToNetBoxStatus, NetBoxGateway, NetBoxVirtualMachine } from './netbox.types';

interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  results: T[];
}

export class NetBoxClient implements NetBoxGateway {
  private readonly baseUrl: string;
  private readonly clusterCache = new Map<string, number>();
  private readonly clusterTypeCache = new Map<string, number>();
  private readonly tagCache = new Map<string, number>();

  constructor(
    netboxUrl: string,
    private readonly token: string,
  ) {
    this.baseUrl = netboxUrl.replace(/\/$/, '');
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api${path}`, {
      ...init,
      headers: {
        Authorization: `Token ${this.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(init.headers ?? {}),
      },
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`NetBox API ${init.method ?? 'GET'} ${path} failed (${res.status}): ${body}`);
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  async ensureTag(name: string, slug: string, color = '00bcd4'): Promise<number> {
    const cached = this.tagCache.get(slug);
    if (cached) return cached;

    const existing = await this.request<PaginatedResponse<{ id: number }>>(
      `/extras/tags/?slug=${encodeURIComponent(slug)}`,
    );
    if (existing.results.length > 0) {
      this.tagCache.set(slug, existing.results[0].id);
      return existing.results[0].id;
    }

    const created = await this.request<{ id: number }>('/extras/tags/', {
      method: 'POST',
      body: JSON.stringify({ name, slug, color }),
    });
    this.tagCache.set(slug, created.id);
    return created.id;
  }

  async ensureClusterType(provider: ProviderName): Promise<number> {
    const slug = `provider-${provider}`;
    const cached = this.clusterTypeCache.get(slug);
    if (cached) return cached;

    const existing = await this.request<PaginatedResponse<{ id: number }>>(
      `/virtualization/cluster-types/?slug=${encodeURIComponent(slug)}`,
    );
    if (existing.results.length > 0) {
      this.clusterTypeCache.set(slug, existing.results[0].id);
      return existing.results[0].id;
    }

    const created = await this.request<{ id: number }>('/virtualization/cluster-types/', {
      method: 'POST',
      body: JSON.stringify({ name: provider.toUpperCase(), slug }),
    });
    this.clusterTypeCache.set(slug, created.id);
    return created.id;
  }

  async ensureCluster(clusterName: string, provider: ProviderName): Promise<number> {
    const cached = this.clusterCache.get(clusterName);
    if (cached) return cached;

    const existing = await this.request<PaginatedResponse<{ id: number }>>(
      `/virtualization/clusters/?name=${encodeURIComponent(clusterName)}`,
    );
    if (existing.results.length > 0) {
      this.clusterCache.set(clusterName, existing.results[0].id);
      return existing.results[0].id;
    }

    const typeId = await this.ensureClusterType(provider);
    const created = await this.request<{ id: number }>('/virtualization/clusters/', {
      method: 'POST',
      body: JSON.stringify({ name: clusterName, type: typeId }),
    });
    this.clusterCache.set(clusterName, created.id);
    return created.id;
  }

  async listManagedVms(provider?: ProviderName): Promise<NetBoxVirtualMachine[]> {
    const filter = provider
      ? `?tag=managed-by-inventory-sync&cf_provider=${encodeURIComponent(provider)}&limit=500`
      : `?tag=managed-by-inventory-sync&limit=500`;
    const data = await this.request<PaginatedResponse<NetBoxVirtualMachine>>(
      `/virtualization/virtual-machines/${filter}`,
    );
    return data.results;
  }

  async createVm(vm: NormalizedVM, clusterId: number): Promise<NetBoxVirtualMachine> {
    const managedTagId = await this.ensureTag('managed-by-inventory-sync', 'managed-by-inventory-sync');
    const created = await this.request<NetBoxVirtualMachine>('/virtualization/virtual-machines/', {
      method: 'POST',
      body: JSON.stringify({
        name: vm.hostname,
        status: mapPowerStateToNetBoxStatus(vm.powerState),
        cluster: clusterId,
        vcpus: vm.cpuCores,
        memory: vm.ramMb,
        disk: vm.diskGb,
        tags: [managedTagId],
        comments: `OS: ${vm.os} | Provider: ${vm.provider}`,
        custom_fields: {
          external_id: vm.externalId,
          provider: vm.provider,
          owner: vm.owner,
          source_checksum: vm.checksum,
          last_synced_at: new Date().toISOString(),
        },
      }),
    });

    await this.syncPrimaryIp(created.id, vm.ips);
    return created;
  }

  async updateVm(
    netboxId: number,
    vm: NormalizedVM,
    clusterId: number,
  ): Promise<NetBoxVirtualMachine> {
    const managedTagId = await this.ensureTag('managed-by-inventory-sync', 'managed-by-inventory-sync');
    const updated = await this.request<NetBoxVirtualMachine>(
      `/virtualization/virtual-machines/${netboxId}/`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          name: vm.hostname,
          status: mapPowerStateToNetBoxStatus(vm.powerState),
          cluster: clusterId,
          vcpus: vm.cpuCores,
          memory: vm.ramMb,
          disk: vm.diskGb,
          tags: [managedTagId],
          comments: `OS: ${vm.os} | Provider: ${vm.provider}`,
          custom_fields: {
            external_id: vm.externalId,
            provider: vm.provider,
            owner: vm.owner,
            source_checksum: vm.checksum,
            last_synced_at: new Date().toISOString(),
          },
        }),
      },
    );

    await this.syncPrimaryIp(netboxId, vm.ips);
    return updated;
  }

  async decommissionVm(netboxId: number): Promise<void> {
    const orphanTagId = await this.ensureTag('orphaned', 'orphaned', 'f44336');
    const managedTagId = await this.ensureTag('managed-by-inventory-sync', 'managed-by-inventory-sync');
    await this.request(`/virtualization/virtual-machines/${netboxId}/`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'decommissioning',
        tags: [managedTagId, orphanTagId],
        custom_fields: {
          last_synced_at: new Date().toISOString(),
        },
      }),
    });
  }

  private async syncPrimaryIp(vmId: number, ips: string[]): Promise<void> {
    if (ips.length === 0) return;
    const primaryCidr = ips[0].includes('/') ? ips[0] : `${ips[0]}/32`;

    const existingIfaces = await this.request<PaginatedResponse<{ id: number; name: string }>>(
      `/virtualization/interfaces/?virtual_machine_id=${vmId}`,
    );

    let ifaceId: number;
    if (existingIfaces.results.length > 0) {
      ifaceId = existingIfaces.results[0].id;
    } else {
      const createdIface = await this.request<{ id: number }>('/virtualization/interfaces/', {
        method: 'POST',
        body: JSON.stringify({ virtual_machine: vmId, name: 'eth0' }),
      });
      ifaceId = createdIface.id;
    }

    const existingIps = await this.request<PaginatedResponse<{ id: number; address: string }>>(
      `/ipam/ip-addresses/?address=${encodeURIComponent(primaryCidr)}`,
    );

    let ipId: number;
    if (existingIps.results.length > 0) {
      ipId = existingIps.results[0].id;
      await this.request(`/ipam/ip-addresses/${ipId}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          assigned_object_type: 'virtualization.vminterface',
          assigned_object_id: ifaceId,
        }),
      });
    } else {
      const createdIp = await this.request<{ id: number }>('/ipam/ip-addresses/', {
        method: 'POST',
        body: JSON.stringify({
          address: primaryCidr,
          status: 'active',
          assigned_object_type: 'virtualization.vminterface',
          assigned_object_id: ifaceId,
        }),
      });
      ipId = createdIp.id;
    }

    await this.request(`/virtualization/virtual-machines/${vmId}/`, {
      method: 'PATCH',
      body: JSON.stringify({ primary_ip4: ipId }),
    });
  }
}
