import { ProviderName } from '../../domain/normalized-vm';

export type FixtureScenario = 'baseline' | 'decommission';

export const MOCK_FIXTURES: Record<ProviderName, Record<string, unknown>[]> = {
  aws: [
    {
      InstanceId: 'i-0a1b2c3d4e5f00001',
      InstanceType: 't3.large',
      State: { Name: 'running' },
      PrivateIpAddress: '10.10.1.15',
      PublicIpAddress: '54.210.14.88',
      Placement: { AvailabilityZone: 'us-east-1a' },
      PlatformDetails: 'Ubuntu 22.04 LTS',
      CpuOptions: { CoreCount: 2, ThreadsPerCore: 1 },
      MemoryMiB: 8192,
      DiskGb: 80,
      Tags: [
        { Key: 'Name', Value: 'api-gateway-prod-01.aws.internal' },
        { Key: 'owner', Value: 'platform-team' },
        { Key: 'env', Value: 'production' },
      ],
    },
    {
      InstanceId: 'i-0a1b2c3d4e5f00002',
      InstanceType: 'm6i.xlarge',
      State: { Name: 'stopped' },
      PrivateIpAddress: '10.10.1.28',
      Placement: { AvailabilityZone: 'us-east-1b' },
      PlatformDetails: 'Amazon Linux 2023',
      CpuOptions: { CoreCount: 4, ThreadsPerCore: 1 },
      MemoryMiB: 16384,
      DiskGb: 120,
      Tags: [
        { Key: 'Name', Value: 'batch-worker-02.aws.internal' },
        { Key: 'env', Value: 'staging' },
      ],
    },
  ],
  azure: [
    {
      id: '/subscriptions/sub-001/resourceGroups/rg-core/providers/Microsoft.Compute/virtualMachines/az-auth-01',
      name: 'az-auth-01.azure.internal',
      location: 'eastus',
      properties: {
        hardwareProfile: { vmSize: 'Standard_D4s_v5', vcpus: 4, ramMb: 16384 },
        storageProfile: { osDisk: { osType: 'Linux', osVersion: 'Ubuntu 24.04', diskSizeGB: 100 } },
        instanceView: { statuses: [{ code: 'PowerState/running' }] },
      },
      ips: ['10.20.2.10'],
      tags: { owner: 'identity-team', env: 'production' },
    },
  ],
  gcp: [
    {
      id: '4910293847561001',
      name: 'gcp-analytics-01.gcp.internal',
      zone: 'us-central1-a',
      machineType: 'n2-standard-4',
      status: 'RUNNING',
      cpuCount: 4,
      ramMb: 16384,
      disks: [{ diskSizeGb: 200 }],
      guestOs: 'Debian 12',
      networkInterfaces: [{ networkIP: '10.30.3.12' }],
      labels: { owner: 'data-engineering', env: 'production' },
    },
  ],
  proxmox: [
    {
      vmid: 101,
      name: 'pve-k8s-node-01.lab.internal',
      node: 'pve-node-1',
      status: 'running',
      maxcpu: 8,
      maxmem: 34359738368,
      maxdisk: 214748364800,
      ostype: 'l26',
      osName: 'Rocky Linux 9.4',
      ips: ['192.168.50.101'],
      tags: 'k8s;lab;owner=infra-ops',
    },
    {
      vmid: 102,
      name: 'pve-legacy-db-02.lab.internal',
      node: 'pve-node-2',
      status: 'stopped',
      maxcpu: 4,
      maxmem: 8589934592,
      maxdisk: 107374182400,
      ostype: 'l26',
      osName: 'Ubuntu 20.04',
      ips: ['192.168.50.102'],
      tags: 'legacy;owner=dba-team',
    },
  ],
  vmware: [
    {
      vm: 'vm-401',
      name: 'esx-erp-app-01.corp.internal',
      power_state: 'POWERED_ON',
      cpu: { count: 4 },
      memory: { size_MiB: 16384 },
      disks: [{ capacity: 161061273600 }],
      guest_OS: 'RHEL_9_64',
      cluster: 'vsphere-dc1-cluster-a',
      ips: ['172.16.10.41'],
      tags: { owner: 'erp-team', tier: 'app' },
    },
  ],
};

/**
 * In the "decommission" scenario, AWS instance i-0a1b2c3d4e5f00002 is removed
 * from the source platform so the sync engine marks it decommissioning/offline in NetBox.
 */
export function getMockFixtures(
  provider: ProviderName,
  scenario: FixtureScenario = 'baseline',
): Record<string, unknown>[] {
  const base = MOCK_FIXTURES[provider];
  if (scenario === 'decommission' && provider === 'aws') {
    return base.filter((item) => item.InstanceId !== 'i-0a1b2c3d4e5f00002');
  }
  return base;
}
