import { NormalizedVM } from '../domain/normalized-vm';
import { DriftOrphanFinding } from '../persistence/inventory.repository';
import {
  extractNetBoxStatusValue,
  mapPowerStateToNetBoxStatus,
  NetBoxVirtualMachine,
} from './netbox.types';

export interface DriftDiff {
  field: string;
  netboxValue: unknown;
  sourceValue: unknown;
}

/**
 * Compares live NetBox VM attributes against the authoritative source VM.
 * If NetBox was edited out-of-band, field-level diffs are returned.
 */
export function detectVmDrift(
  netboxVm: NetBoxVirtualMachine,
  sourceVm: NormalizedVM,
): DriftDiff[] {
  const diffs: DriftDiff[] = [];

  if (netboxVm.name !== sourceVm.hostname) {
    diffs.push({ field: 'hostname', netboxValue: netboxVm.name, sourceValue: sourceVm.hostname });
  }
  if (Number(netboxVm.vcpus ?? 0) !== sourceVm.cpuCores) {
    diffs.push({ field: 'vcpus', netboxValue: netboxVm.vcpus, sourceValue: sourceVm.cpuCores });
  }
  if (Number(netboxVm.memory ?? 0) !== sourceVm.ramMb) {
    diffs.push({ field: 'memory', netboxValue: netboxVm.memory, sourceValue: sourceVm.ramMb });
  }
  if (Number(netboxVm.disk ?? 0) !== sourceVm.diskGb) {
    diffs.push({ field: 'disk', netboxValue: netboxVm.disk, sourceValue: sourceVm.diskGb });
  }

  const expectedStatus = mapPowerStateToNetBoxStatus(sourceVm.powerState);
  const actualStatus = extractNetBoxStatusValue(netboxVm);
  if (actualStatus !== expectedStatus) {
    diffs.push({ field: 'status', netboxValue: actualStatus, sourceValue: expectedStatus });
  }

  return diffs;
}

export function buildGovernanceFindings(sourceVms: NormalizedVM[]): DriftOrphanFinding[] {
  const findings: DriftOrphanFinding[] = [];
  for (const vm of sourceVms) {
    if (!vm.owner) {
      findings.push({
        reportType: 'missing_owner',
        provider: vm.provider,
        externalId: vm.externalId,
        vmName: vm.hostname,
        details: {
          reason: 'VM is missing required owner/team tag',
          clusterRegion: vm.clusterRegion,
        },
      });
    }
  }
  return findings;
}
