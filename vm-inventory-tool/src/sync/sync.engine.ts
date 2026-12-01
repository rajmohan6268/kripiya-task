import { CollectOptions, PlatformCollector } from '../domain/collector.interface';
import { ProviderName } from '../domain/normalized-vm';
import {
  DriftOrphanFinding,
  InventoryRepository,
  SyncRunCounts,
} from '../persistence/inventory.repository';
import { buildGovernanceFindings, detectVmDrift } from './drift.detector';
import { extractNetBoxStatusValue, NetBoxGateway, NetBoxVirtualMachine } from './netbox.types';

export interface SyncResult {
  runId: number;
  provider: ProviderName;
  counts: SyncRunCounts;
  findings: DriftOrphanFinding[];
}

export class SyncEngine {
  constructor(
    private readonly collectors: Record<ProviderName, PlatformCollector>,
    private readonly netbox: NetBoxGateway,
    private readonly repository: InventoryRepository,
  ) {}

  async syncProvider(provider: ProviderName, options?: CollectOptions): Promise<SyncResult> {
    const collector = this.collectors[provider];
    const runId = await this.repository.createSyncRun(provider, collector.mode);
    const counts: SyncRunCounts = { created: 0, updated: 0, decommissioned: 0, unchanged: 0 };
    const findings: DriftOrphanFinding[] = [];

    try {
      const records = await collector.collect(options);
      const existingVms = await this.netbox.listManagedVms(provider);
      const existingByExternalId = new Map<string, NetBoxVirtualMachine>();

      for (const vm of existingVms) {
        const extId = vm.custom_fields?.external_id;
        if (extId) {
          existingByExternalId.set(extId, vm);
        }
      }

      const seenExternalIds: string[] = [];

      for (const record of records) {
        const vm = record.normalized;
        seenExternalIds.push(vm.externalId);
        await this.repository.upsertSnapshot(record.raw, vm);

        const clusterId = await this.netbox.ensureCluster(vm.clusterRegion, vm.provider);
        const existing = existingByExternalId.get(vm.externalId);

        if (!existing) {
          await this.netbox.createVm(vm, clusterId);
          counts.created += 1;
          continue;
        }

        const driftDiffs = detectVmDrift(existing, vm);
        if (driftDiffs.length > 0) {
          findings.push({
            reportType: 'drift',
            provider,
            externalId: vm.externalId,
            vmName: vm.hostname,
            details: { diffs: driftDiffs },
          });
        }

        const checksumMatches = existing.custom_fields?.source_checksum === vm.checksum;
        if (checksumMatches && driftDiffs.length === 0) {
          counts.unchanged += 1;
        } else {
          await this.netbox.updateVm(existing.id, vm, clusterId);
          counts.updated += 1;
        }
      }

      // Governance check: VMs without owner metadata
      findings.push(...buildGovernanceFindings(records.map((r) => r.normalized)));

      // Decommission VMs present in NetBox that disappeared from source
      for (const existing of existingVms) {
        const extId = existing.custom_fields?.external_id;
        if (!extId || seenExternalIds.includes(extId)) continue;

        const currentStatus = extractNetBoxStatusValue(existing);
        if (currentStatus !== 'decommissioning') {
          await this.netbox.decommissionVm(existing.id);
          counts.decommissioned += 1;
        }

        findings.push({
          reportType: 'orphan',
          provider,
          externalId: extId,
          vmName: existing.name,
          details: {
            reason: 'VM present in NetBox but missing from latest platform collection',
            netboxId: existing.id,
          },
        });
      }

      await this.repository.markMissingSnapshotsInactive(provider, seenExternalIds);
      await this.repository.replaceFindingsForRun(runId, findings);
      await this.repository.completeSyncRun(runId, counts);

      return { runId, provider, counts, findings };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.repository.failSyncRun(runId, message);
      throw error;
    }
  }

  async syncAll(options?: CollectOptions): Promise<SyncResult[]> {
    const results: SyncResult[] = [];
    for (const provider of Object.keys(this.collectors) as ProviderName[]) {
      results.push(await this.syncProvider(provider, options));
    }
    return results;
  }
}
