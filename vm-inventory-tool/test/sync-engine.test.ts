import { describe, expect, it } from 'vitest';
import { createCollectorRegistry } from '../src/collectors/collector.registry';
import { AppConfig } from '../src/config/env';
import { NormalizedVM, ProviderName } from '../src/domain/normalized-vm';
import {
  DriftOrphanFinding,
  InventoryRepository,
  SyncRunCounts,
} from '../src/persistence/inventory.repository';
import {
  mapPowerStateToNetBoxStatus,
  NetBoxGateway,
  NetBoxVirtualMachine,
} from '../src/sync/netbox.types';
import { SyncEngine } from '../src/sync/sync.engine';

class InMemoryNetBoxGateway implements NetBoxGateway {
  public vms = new Map<number, NetBoxVirtualMachine>();
  private nextId = 1;
  private clusterSeq = 1;
  private clusters = new Map<string, number>();

  async ensureCluster(clusterName: string): Promise<number> {
    if (!this.clusters.has(clusterName)) {
      this.clusters.set(clusterName, this.clusterSeq++);
    }
    return this.clusters.get(clusterName)!;
  }

  async listManagedVms(provider?: ProviderName): Promise<NetBoxVirtualMachine[]> {
    const all = [...this.vms.values()];
    return provider ? all.filter((vm) => vm.custom_fields.provider === provider) : all;
  }

  async createVm(vm: NormalizedVM, clusterId: number): Promise<NetBoxVirtualMachine> {
    const id = this.nextId++;
    const record: NetBoxVirtualMachine = {
      id,
      name: vm.hostname,
      status: { value: mapPowerStateToNetBoxStatus(vm.powerState) },
      vcpus: vm.cpuCores,
      memory: vm.ramMb,
      disk: vm.diskGb,
      cluster: { id: clusterId, name: vm.clusterRegion },
      tags: [{ name: 'managed-by-inventory-sync', slug: 'managed-by-inventory-sync' }],
      custom_fields: {
        external_id: vm.externalId,
        provider: vm.provider,
        owner: vm.owner,
        source_checksum: vm.checksum,
      },
    };
    this.vms.set(id, record);
    return record;
  }

  async updateVm(
    netboxId: number,
    vm: NormalizedVM,
    clusterId: number,
  ): Promise<NetBoxVirtualMachine> {
    const updated: NetBoxVirtualMachine = {
      id: netboxId,
      name: vm.hostname,
      status: { value: mapPowerStateToNetBoxStatus(vm.powerState) },
      vcpus: vm.cpuCores,
      memory: vm.ramMb,
      disk: vm.diskGb,
      cluster: { id: clusterId, name: vm.clusterRegion },
      tags: [{ name: 'managed-by-inventory-sync', slug: 'managed-by-inventory-sync' }],
      custom_fields: {
        external_id: vm.externalId,
        provider: vm.provider,
        owner: vm.owner,
        source_checksum: vm.checksum,
      },
    };
    this.vms.set(netboxId, updated);
    return updated;
  }

  async decommissionVm(netboxId: number): Promise<void> {
    const existing = this.vms.get(netboxId);
    if (existing) {
      existing.status = { value: 'decommissioning' };
    }
  }
}

class InMemoryRepository {
  private runSeq = 1;
  public findings: DriftOrphanFinding[] = [];
  public runs: Array<{ id: number; counts?: SyncRunCounts }> = [];

  async createSyncRun(): Promise<number> {
    const id = this.runSeq++;
    this.runs.push({ id });
    return id;
  }
  async completeSyncRun(runId: number, counts: SyncRunCounts): Promise<void> {
    const run = this.runs.find((r) => r.id === runId);
    if (run) run.counts = counts;
  }
  async failSyncRun(): Promise<void> {}
  async upsertSnapshot(): Promise<void> {}
  async markMissingSnapshotsInactive(): Promise<string[]> {
    return [];
  }
  async replaceFindingsForRun(_runId: number, findings: DriftOrphanFinding[]): Promise<void> {
    this.findings.push(...findings);
  }
}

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

describe('SyncEngine Idempotency, Drift, and Decommission', () => {
  it('performs create -> no-op re-sync -> drift detection -> decommission', async () => {
    const netbox = new InMemoryNetBoxGateway();
    const repo = new InMemoryRepository();
    const collectors = createCollectorRegistry(testConfig);
    const engine = new SyncEngine(collectors, netbox, repo as unknown as InventoryRepository);

    // 1. Initial sync creates 2 AWS VMs and flags 1 missing_owner governance finding
    const first = await engine.syncProvider('aws', { scenario: 'baseline' });
    expect(first.counts).toEqual({ created: 2, updated: 0, decommissioned: 0, unchanged: 0 });
    expect(first.findings.some((f) => f.reportType === 'missing_owner')).toBe(true);

    // 2. Immediate re-sync is strictly idempotent
    const second = await engine.syncProvider('aws', { scenario: 'baseline' });
    expect(second.counts).toEqual({ created: 0, updated: 0, decommissioned: 0, unchanged: 2 });

    // 3. Simulate out-of-band NetBox edit -> drift detected & reconciled
    const firstVm = netbox.vms.get(1)!;
    firstVm.vcpus = 99;
    const third = await engine.syncProvider('aws', { scenario: 'baseline' });
    expect(third.counts.updated).toBe(1);
    expect(third.findings.some((f) => f.reportType === 'drift')).toBe(true);
    expect(netbox.vms.get(1)!.vcpus).toBe(2);

    // 4. Decommission scenario -> missing VM marked decommissioning + orphan finding recorded
    const fourth = await engine.syncProvider('aws', { scenario: 'decommission' });
    expect(fourth.counts.decommissioned).toBe(1);
    expect(fourth.findings.some((f) => f.reportType === 'orphan')).toBe(true);
    expect(netbox.vms.get(2)!.status).toEqual({ value: 'decommissioning' });
  });
});
