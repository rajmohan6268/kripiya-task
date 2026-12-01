import { AppConfig } from '../config/env';
import { PlatformCollector } from '../domain/collector.interface';
import { ProviderName } from '../domain/normalized-vm';
import { AwsCollector } from './aws.collector';
import { AzureCollector } from './azure.collector';
import { GcpCollector } from './gcp.collector';
import { ProxmoxCollector } from './proxmox.collector';
import { VmwareCollector } from './vmware.collector';

export function createCollectorRegistry(config: AppConfig): Record<ProviderName, PlatformCollector> {
  return {
    aws: new AwsCollector(config),
    azure: new AzureCollector(config),
    gcp: new GcpCollector(config),
    proxmox: new ProxmoxCollector(config),
    vmware: new VmwareCollector(config),
  };
}
